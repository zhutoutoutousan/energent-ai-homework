import { describe, expect, it } from 'vitest';
import {
  TASK_SCENARIOS,
  conversationsSchema,
  conversationSummarySchema,
  createTaskRequestSchema,
  createTaskResponseSchema,
  messagesPageSchema,
  streamErrorSchema,
  subagentEventsSchema,
  taskEndedSchema,
  taskScenarioSchema,
  textDeltaSchema,
  wireEventSchema,
} from './types';

describe('wireEventSchema', () => {
  it('accepts a minimal event and fills defaults', () => {
    const parsed = wireEventSchema.parse({ type: 'assistant' });
    expect(parsed.type).toBe('assistant');
    expect(parsed.text).toBe('');
    expect(parsed.action).toBeUndefined();
    expect(parsed.tool_use_id).toBeUndefined();
    expect(parsed.message_id).toBe('');
  });

  it('accepts a full official-contract event', () => {
    const parsed = wireEventSchema.parse({
      type: 'tool_result',
      text: 'done',
      action: 'read_completed',
      tool_use_id: 'call_1',
      visualization: { type: 'text', text: 'file body' },
      instructions: { foo: 'bar' },
      data: { total_context_tokens: 10, max_context_tokens: 100 },
      message_id: 'msg_1',
      message_role: 'assistant',
      timestamp: '2026-12-27T10:00:00Z',
      message_created_at: '2026-12-27T09:59:59Z',
    });
    expect(parsed.action).toBe('read_completed');
    expect(parsed.tool_use_id).toBe('call_1');
    expect(parsed.visualization).toEqual({ type: 'text', text: 'file body' });
    expect(parsed.data).toEqual({ total_context_tokens: 10, max_context_tokens: 100 });
    expect(parsed.message_role).toBe('assistant');
  });

  it('normalises nullish nullable fields', () => {
    const parsed = wireEventSchema.parse({
      type: 'user',
      text: null,
      action: null,
      tool_use_id: null,
      message_id: null,
    });
    expect(parsed.text).toBe('');
    expect(parsed.action).toBeUndefined();
    expect(parsed.tool_use_id).toBeUndefined();
    expect(parsed.message_id).toBe('');
  });

  it('keeps unknown fields for forward compatibility', () => {
    const parsed = wireEventSchema.parse({ type: 'future_type', future_field: 42, nested: { ok: true } });
    expect(parsed.type).toBe('future_type');
    expect((parsed as Record<string, unknown>).future_field).toBe(42);
  });

  it('rejects events missing or with an empty type', () => {
    expect(wireEventSchema.safeParse({}).success).toBe(false);
    expect(wireEventSchema.safeParse({ type: '' }).success).toBe(false);
    expect(wireEventSchema.safeParse({ type: 123 }).success).toBe(false);
    expect(wireEventSchema.safeParse(null).success).toBe(false);
  });

  it('rejects non-string text and message_id values', () => {
    expect(wireEventSchema.safeParse({ type: 'user', text: 5 }).success).toBe(false);
    expect(wireEventSchema.safeParse({ type: 'user', message_id: 5 }).success).toBe(false);
    expect(wireEventSchema.safeParse({ type: 'user', action: 5 }).success).toBe(false);
  });
});

describe('conversations schema', () => {
  it('accepts the official conversations array', () => {
    const parsed = conversationsSchema.parse([
      { id: 'conv_1', title: 'Box run' },
      { id: 'conv_2', title: '' },
    ]);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.title).toBe('Box run');
  });

  it('rejects malformed conversation payloads', () => {
    expect(conversationsSchema.safeParse({ id: 'x', title: 'y' }).success).toBe(false);
    expect(conversationsSchema.safeParse([{ id: '', title: 'x' }]).success).toBe(false);
    expect(conversationsSchema.safeParse([{ id: 'x' }]).success).toBe(false);
    expect(conversationsSchema.safeParse([{ id: 'x', title: 7 }]).success).toBe(false);
    expect(conversationSummarySchema.safeParse(null).success).toBe(false);
  });
});

describe('messagesPageSchema', () => {
  it('accepts a full history page', () => {
    const parsed = messagesPageSchema.parse({
      events: [
        { type: 'user', text: 'hello', message_id: 'm1', timestamp: '2026-12-27T10:00:00Z' },
        { type: 'assistant', text: 'hi', message_id: 'm2' },
      ],
      next_cursor: 'older-1',
      newer_cursor: 'newer-1',
      has_more: true,
      has_more_newer: true,
      anchor_message_id: 'm2',
    });
    expect(parsed.events).toHaveLength(2);
    expect(parsed.next_cursor).toBe('older-1');
    expect(parsed.newer_cursor).toBe('newer-1');
    expect(parsed.has_more).toBe(true);
    expect(parsed.has_more_newer).toBe(true);
    expect(parsed.anchor_message_id).toBe('m2');
  });

  it('fills defaults for omitted / null optional fields', () => {
    const parsed = messagesPageSchema.parse({ events: [], has_more: false });
    expect(parsed.next_cursor).toBeNull();
    expect(parsed.newer_cursor).toBeNull();
    expect(parsed.has_more_newer).toBe(false);
    expect(parsed.anchor_message_id).toBeNull();
  });

  it('accepts null cursors and nullish event fields', () => {
    const parsed = messagesPageSchema.parse({
      events: [
        {
          type: 'tool_result',
          text: null,
          visualization: null,
          data: null,
          message_id: null,
          action: null,
          tool_use_id: null,
        },
      ],
      next_cursor: null,
      newer_cursor: null,
      has_more: false,
      anchor_message_id: null,
    });
    expect(parsed.events[0]?.text).toBe('');
    expect(parsed.events[0]?.visualization).toBeNull();
    expect(parsed.has_more_newer).toBe(false);
  });

  it('rejects malformed history pages', () => {
    expect(messagesPageSchema.safeParse({ events: [], has_more: 'no' }).success).toBe(false);
    expect(messagesPageSchema.safeParse({ events: [], has_more: false, has_more_newer: null }).success).toBe(false);
    expect(messagesPageSchema.safeParse({ events: 'nope', has_more: false }).success).toBe(false);
    expect(messagesPageSchema.safeParse({ has_more: false }).success).toBe(false);
    expect(messagesPageSchema.safeParse({ events: [null], has_more: false }).success).toBe(false);
    expect(messagesPageSchema.safeParse({ events: [{ text: 'x' }], has_more: false }).success).toBe(false);
  });
});

describe('subagentEventsSchema', () => {
  it('accepts an array of events and rejects non-arrays', () => {
    expect(subagentEventsSchema.parse([{ type: 'thinking', text: 'hmm' }])).toHaveLength(1);
    expect(subagentEventsSchema.safeParse({ events: [] }).success).toBe(false);
    expect(subagentEventsSchema.safeParse([{ type: '' }]).success).toBe(false);
  });
});

describe('task schemas', () => {
  it('enumerates the official scenarios', () => {
    expect(TASK_SCENARIOS).toEqual(['happy', 'slow_start', 'burst', 'tool_error', 'drop', 'long_history']);
    expect(taskScenarioSchema.safeParse('drop').success).toBe(true);
    expect(taskScenarioSchema.safeParse('unknown').success).toBe(false);
  });

  it('validates create-task requests', () => {
    expect(createTaskRequestSchema.parse({})).toEqual({});
    expect(createTaskRequestSchema.parse({ conversation_id: 'conv_1', scenario: 'burst' })).toEqual({
      conversation_id: 'conv_1',
      scenario: 'burst',
    });
    expect(createTaskRequestSchema.safeParse({ conversation_id: '' }).success).toBe(false);
    expect(createTaskRequestSchema.safeParse({ scenario: 'nope' }).success).toBe(false);
    expect(createTaskRequestSchema.safeParse({ conversation_id: 5 }).success).toBe(false);
  });

  it('validates create-task responses', () => {
    expect(createTaskResponseSchema.parse({ task_id: 'task_1' })).toEqual({ task_id: 'task_1' });
    expect(createTaskResponseSchema.safeParse({ task_id: '' }).success).toBe(false);
    expect(createTaskResponseSchema.safeParse({}).success).toBe(false);
    expect(createTaskResponseSchema.safeParse({ task_id: 5 }).success).toBe(false);
  });
});

describe('stream frame schemas', () => {
  it('validates text_delta payloads', () => {
    expect(textDeltaSchema.parse({ type: 'text_delta', message_id: 'm1', delta: 'Hello' })).toEqual({
      type: 'text_delta',
      message_id: 'm1',
      delta: 'Hello',
    });
    expect(textDeltaSchema.safeParse({ type: 'text_delta', message_id: 'm1', delta: '' }).success).toBe(true);
    expect(textDeltaSchema.safeParse({ type: 'text_delta', message_id: '', delta: 'x' }).success).toBe(false);
    expect(textDeltaSchema.safeParse({ type: 'text_delta', delta: 'x' }).success).toBe(false);
    expect(textDeltaSchema.safeParse({ type: 'text_delta', message_id: 'm1' }).success).toBe(false);
    expect(textDeltaSchema.safeParse({ type: 'text_delta', message_id: 'm1', delta: 5 }).success).toBe(false);
    expect(textDeltaSchema.safeParse({ type: 'other', message_id: 'm1', delta: 'x' }).success).toBe(false);
  });

  it('validates error payloads', () => {
    expect(streamErrorSchema.parse({ type: 'error', message: 'boom' })).toEqual({ type: 'error', message: 'boom' });
    expect(
      streamErrorSchema.parse({ type: 'error', code: 'rate_limit', message: 'slow down', retryable: true }),
    ).toEqual({ type: 'error', code: 'rate_limit', message: 'slow down', retryable: true });
    expect(streamErrorSchema.safeParse({ type: 'error' }).success).toBe(false);
    expect(streamErrorSchema.safeParse({ type: 'error', message: 'x', retryable: 'yes' }).success).toBe(false);
    expect(streamErrorSchema.safeParse({ type: 'error', message: 'x', code: 5 }).success).toBe(false);
    expect(streamErrorSchema.safeParse({ type: 'other', message: 'x' }).success).toBe(false);
  });

  it('validates task_ended payloads', () => {
    expect(taskEndedSchema.parse({ type: 'task_ended' })).toEqual({ type: 'task_ended' });
    expect(taskEndedSchema.safeParse({ type: 'task_ended', extra: true }).success).toBe(true);
    expect(taskEndedSchema.safeParse({ type: 'done' }).success).toBe(false);
    expect(taskEndedSchema.safeParse({}).success).toBe(false);
  });
});
