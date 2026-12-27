import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { wireEventSchema } from '../../api/types';
import type {
  AssistantItem,
  ContextUsageItem,
  FileItem,
  PlanItem,
  QuestionItem,
  SubagentItem,
  TimelineItem,
  ToolItem,
  UserItem,
} from '../events/timelineTypes';
import type { StreamEvent, StreamFrame } from './frameCodec';
import {
  applyStreamFrame,
  createRunState,
  describeRunProgress,
  finalizeRun,
  hasAgentProgress,
  planProgress,
  type RunState,
} from './streamReducer';

function baseState(items: TimelineItem[] = []): RunState {
  return createRunState({
    runId: 'run_1',
    conversationId: 'conv_1',
    submitId: 'sub_1',
    prompt: 'Make a box',
    scenario: 'happy',
    createdAt: 100,
    items,
  });
}

function frame(id: number, event: StreamEvent): StreamFrame {
  return { id, event };
}

function wireFrame(id: number, fields: Record<string, unknown> & { type: string }): StreamFrame {
  return frame(id, {
    type: 'wire',
    event: wireEventSchema.parse({ text: '', message_id: 'm1', ...fields }),
  });
}

function deltaFrame(id: number, messageId: string, delta: string): StreamFrame {
  return frame(id, { type: 'text_delta', message_id: messageId, delta });
}

function userItem(overrides: Partial<UserItem> = {}): UserItem {
  return { id: 'user:1', type: 'user', text: 'hi', ...overrides };
}

describe('createRunState', () => {
  it('initialises running state with defaults', () => {
    const state = baseState([userItem()]);
    expect(state).toEqual({
      runId: 'run_1',
      conversationId: 'conv_1',
      submitId: 'sub_1',
      prompt: 'Make a box',
      scenario: 'happy',
      status: 'running',
      lastEventId: 0,
      buffer: {},
      items: [userItem()],
      error: null,
      errorCode: null,
      createdAt: 100,
      updatedAt: 100,
      terminalSeen: false,
      pending: false,
    });
  });

  it('carries pending flag only when explicitly true', () => {
    const pending = createRunState({
      runId: 'sub_1',
      conversationId: 'conv_1',
      submitId: 'sub_1',
      prompt: 'p',
      scenario: null,
      createdAt: 5,
      items: [],
      pending: true,
    });
    expect(pending.pending).toBe(true);
    expect(pending.scenario).toBeNull();
    expect(baseState().pending).toBe(false);
  });
});

describe('applyStreamFrame duplicate and terminal handling', () => {
  it('ignores frame ids at or below the contiguous watermark (same reference)', () => {
    const initial = baseState();
    const zero = applyStreamFrame(initial, deltaFrame(0, 'm1', 'x'), 10);
    expect(zero).toBe(initial);

    const applied = applyStreamFrame(initial, deltaFrame(1, 'm1', 'a'), 10);
    expect(applyStreamFrame(applied, deltaFrame(1, 'm1', 'b'), 20)).toBe(applied);
    expect(applyStreamFrame(applied, deltaFrame(0, 'm1', 'c'), 20)).toBe(applied);
  });

  it('ignores a duplicate of an already buffered out-of-order frame (same reference)', () => {
    const initial = baseState();
    const buffered = applyStreamFrame(initial, deltaFrame(3, 'm1', 'c'), 10);
    expect(applyStreamFrame(buffered, deltaFrame(3, 'm1', 'different'), 20)).toBe(buffered);
  });

  it('keeps terminal state sticky and ignores later frames (same reference)', () => {
    const ended = applyStreamFrame(baseState(), frame(1, { type: 'task_ended' }), 10);
    expect(ended.status).toBe('success');
    expect(applyStreamFrame(ended, deltaFrame(2, 'm1', 'late'), 20)).toBe(ended);
    expect(applyStreamFrame(ended, frame(2, { type: 'task_ended' }), 20)).toBe(ended);

    const failed = applyStreamFrame(baseState(), frame(1, { type: 'error', code: 'boom', message: 'bad', retryable: true }), 10);
    expect(failed.status).toBe('failed');
    expect(applyStreamFrame(failed, frame(2, { type: 'task_ended' }), 20)).toBe(failed);
    expect(applyStreamFrame(failed, deltaFrame(2, 'm1', 'late'), 20)).toBe(failed);
  });
});

describe('applyStreamFrame ordering and buffering', () => {
  it('buffers out-of-order frames and drains them once contiguous', () => {
    const initial = baseState();
    const withThree = applyStreamFrame(initial, wireFrame(3, { type: 'thinking', text: 'three', message_id: 'm3' }), 10);
    expect(withThree.lastEventId).toBe(0);
    expect(withThree.items).toEqual([]);
    expect(withThree.buffer[3]).toBeDefined();
    expect(initial.buffer).toEqual({});

    const withOne = applyStreamFrame(withThree, wireFrame(1, { type: 'thinking', text: 'one', message_id: 'm1' }), 11);
    expect(withOne.lastEventId).toBe(1);
    expect(withOne.items.map((item) => (item.type === 'thinking' ? item.text : ''))).toEqual(['one']);
    expect(Object.keys(withOne.buffer)).toEqual(['3']);

    const withTwo = applyStreamFrame(withOne, wireFrame(2, { type: 'thinking', text: 'two', message_id: 'm2' }), 12);
    expect(withTwo.lastEventId).toBe(3);
    expect(withTwo.buffer).toEqual({});
    expect(withTwo.items.map((item) => (item.type === 'thinking' ? item.text : ''))).toEqual(['one', 'two', 'three']);
    expect(withTwo.updatedAt).toBe(12);
  });

  it('keeps lastEventId at the highest contiguous applied id', () => {
    let state = baseState();
    state = applyStreamFrame(state, wireFrame(1, { type: 'thinking', text: 'a', message_id: 'm1' }), 1);
    state = applyStreamFrame(state, wireFrame(3, { type: 'thinking', text: 'c', message_id: 'm2' }), 2);
    state = applyStreamFrame(state, wireFrame(5, { type: 'thinking', text: 'e', message_id: 'm3' }), 3);
    expect(state.lastEventId).toBe(1);
    expect(Object.keys(state.buffer).sort()).toEqual(['3', '5']);
    expect(state.items).toHaveLength(1);

    state = applyStreamFrame(state, wireFrame(2, { type: 'thinking', text: 'b', message_id: 'm4' }), 4);
    expect(state.lastEventId).toBe(3);
    expect(Object.keys(state.buffer)).toEqual(['5']);
    expect(state.items).toHaveLength(3);
  });

  it('applies text deltas in id order even when they arrive reversed', () => {
    let state = baseState();
    state = applyStreamFrame(state, deltaFrame(2, 'm1', 'World'), 1);
    state = applyStreamFrame(state, deltaFrame(3, 'm1', '!'), 2);
    expect(state.items).toEqual([]);
    state = applyStreamFrame(state, deltaFrame(1, 'm1', 'Hello '), 3);
    expect(state.lastEventId).toBe(3);
    expect(state.items).toEqual([
      { id: 'msg:m1:assistant', type: 'assistant', text: 'Hello World!', streaming: true },
    ]);
  });

  it('does not mutate the previous buffer or items when applying frames', () => {
    const withThree = applyStreamFrame(baseState(), deltaFrame(3, 'm1', 'c'), 1);
    const bufferBefore = { ...withThree.buffer };
    const itemsBefore = JSON.stringify(withThree.items);
    const next = applyStreamFrame(withThree, deltaFrame(1, 'm1', 'a'), 2);
    expect(withThree.buffer).toEqual(bufferBefore);
    expect(JSON.stringify(withThree.items)).toBe(itemsBefore);
    expect(next).not.toBe(withThree);
  });
});

describe('applyStreamFrame event application', () => {
  it('ignores text from wire user events so no duplicate user bubble appears', () => {
    const state = applyStreamFrame(baseState([userItem()]), wireFrame(1, { type: 'user', text: 'hello', message_id: 'm9' }), 10);
    expect(state.items).toEqual([userItem()]);
    expect(state.lastEventId).toBe(1);
  });

  it('attaches question answers from wire user events', () => {
    let state = baseState();
    state = applyStreamFrame(
      state,
      wireFrame(1, {
        type: 'tool_result',
        action: 'question_completed',
        tool_use_id: 'call_q',
        visualization: { type: 'question', questions: [{ question: 'Q?' }] },
      }),
      10,
    );
    state = applyStreamFrame(
      state,
      wireFrame(2, {
        type: 'user',
        message_id: 'm2',
        text: '<question_answers tool_use_id="call_q"><qa><question>Q?</question><answer>A</answer></qa></question_answers>',
      }),
      11,
    );
    expect(state.items).toHaveLength(1);
    expect(state.items[0]).toMatchObject({ type: 'question', answers: [{ question: 'Q?', answers: ['A'] }] });
  });

  it('applies wire assistant/thinking/tool events through applyRunWireEvent', () => {
    let state = baseState();
    state = applyStreamFrame(state, wireFrame(1, { type: 'thinking', text: 'plan', message_id: 'm1' }), 1);
    state = applyStreamFrame(state, wireFrame(2, { type: 'tool_action', action: 'read', tool_use_id: 'c1', text: 'a.ts', message_id: 'm1' }), 2);
    state = applyStreamFrame(state, wireFrame(3, { type: 'tool_result', action: 'read_completed', tool_use_id: 'c1', text: 'body', message_id: 'm1' }), 3);
    expect(state.items.map((item) => item.type)).toEqual(['thinking', 'tool']);
    expect(state.items[1]).toMatchObject({ id: 'tool:c1', status: 'done', resultText: 'body' });
  });

  it('task_ended marks success, finalizes streaming and clears the buffer', () => {
    let state = baseState([userItem(), { id: 'msg:m1:assistant', type: 'assistant', text: 'partial', streaming: true }]);
    state = applyStreamFrame(state, deltaFrame(1, 'm2', 'more'), 10);
    state = applyStreamFrame(state, frame(2, { type: 'task_ended' }), 20);
    expect(state.status).toBe('success');
    expect(state.terminalSeen).toBe(true);
    expect(state.buffer).toEqual({});
    expect(state.pending).toBe(false);
    expect(state.updatedAt).toBe(20);
    expect(state.items[0]).toEqual(userItem());
    const assistants = state.items.filter((item): item is AssistantItem => item.type === 'assistant');
    expect(assistants.map((item) => item.streaming)).toEqual([false, false]);
  });

  it('error frame marks failure with an error item carrying code/retryable', () => {
    let state = baseState([{ id: 'msg:m1:assistant', type: 'assistant', text: 'partial', streaming: true }]);
    state = applyStreamFrame(
      state,
      frame(1, { type: 'error', code: 'rate_limit', message: 'Too many requests', retryable: true }),
      50,
    );
    expect(state.status).toBe('failed');
    expect(state.error).toBe('Too many requests');
    expect(state.errorCode).toBe('rate_limit');
    expect(state.terminalSeen).toBe(true);
    expect(state.updatedAt).toBe(50);
    const assistant = state.items.find((item): item is AssistantItem => item.type === 'assistant');
    expect(assistant?.streaming).toBe(false);
    expect(state.items[1]).toEqual({
      id: 'stream_error:1',
      type: 'error',
      title: 'Agent error',
      message: 'Too many requests',
      code: 'rate_limit',
      retryable: true,
    });
  });

  it('error frame without code or retryable defaults errorCode and omits optional fields', () => {
    const state = applyStreamFrame(baseState(), frame(1, { type: 'error', message: 'boom', code: undefined, retryable: undefined }), 9);
    expect(state.errorCode).toBe('stream_error');
    const error = state.items[0];
    expect(error).toEqual({ id: 'stream_error:1', type: 'error', title: 'Agent error', message: 'boom' });
    if (error?.type === 'error') {
      expect(error).not.toHaveProperty('code');
      expect(error).not.toHaveProperty('retryable');
    }
  });

  it('buffered error and task_ended frames are applied in id order', () => {
    let state = baseState();
    state = applyStreamFrame(state, frame(2, { type: 'task_ended' }), 1);
    expect(state.status).toBe('running');
    state = applyStreamFrame(state, frame(1, { type: 'error', message: 'boom', code: undefined, retryable: undefined }), 2);
    expect(state.status).toBe('failed');
    expect(state.lastEventId).toBe(2);
    expect(state.items).toHaveLength(1);
    expect(state.items[0]?.type).toBe('error');
  });

  it('skips frames buffered behind a terminal frame and clears the buffer', () => {
    let state = baseState();
    state = applyStreamFrame(state, deltaFrame(1, 'm1', 'a'), 1);
    state = applyStreamFrame(state, wireFrame(3, { type: 'thinking', text: 'late', message_id: 'm2' }), 2);
    state = applyStreamFrame(state, frame(2, { type: 'task_ended' }), 3);
    expect(state.status).toBe('success');
    expect(state.terminalSeen).toBe(true);
    expect(state.buffer).toEqual({});
    expect(state.items).toHaveLength(1);
    expect(state.lastEventId).toBe(3);
  });
});

describe('finalizeRun', () => {
  const items: TimelineItem[] = [
    userItem({ pending: true }),
    { id: 'user:2', type: 'user', text: 'settled' },
    { id: 'msg:m1:assistant', type: 'assistant', text: 'partial', streaming: true },
    { id: 'msg:m2:assistant', type: 'assistant', text: 'full', streaming: false },
  ];

  it('sets terminal fields, clears buffer, finalizes streaming and clears pending echoes', () => {
    const initial = { ...baseState(items), buffer: { 5: { type: 'task_ended' as const } }, pending: true };
    const finished = finalizeRun(initial, 'failed', { error: 'boom', errorCode: 'E1', now: 999 });
    expect(finished.status).toBe('failed');
    expect(finished.error).toBe('boom');
    expect(finished.errorCode).toBe('E1');
    expect(finished.buffer).toEqual({});
    expect(finished.terminalSeen).toBe(true);
    expect(finished.pending).toBe(false);
    expect(finished.updatedAt).toBe(999);
    expect(finished.items[0]).toEqual(userItem({ pending: false }));
    expect(finished.items[1]).toBe(items[1]);
    expect(finished.items[2]).toEqual({ id: 'msg:m1:assistant', type: 'assistant', text: 'partial', streaming: false });
    expect(finished.items[3]).toBe(items[3]);
  });

  it('defaults error fields to null and is idempotent for the same terminal status', () => {
    const first = finalizeRun(baseState(items), 'cancelled', { now: 10 });
    expect(first.error).toBeNull();
    expect(first.errorCode).toBeNull();
    const second = finalizeRun(first, 'cancelled', { error: 'ignored', errorCode: 'X', now: 20 });
    expect(second.status).toBe('cancelled');
    expect(second.error).toBeNull();
    expect(second.errorCode).toBeNull();
    expect(second.updatedAt).toBe(10);
    expect(second.items).toEqual(first.items);
    expect(second).not.toBe(first);
  });

  it('allows overriding status once with a different terminal status', () => {
    const success = finalizeRun(baseState(), 'success', { now: 10 });
    const failed = finalizeRun(success, 'failed', { error: 'late failure', errorCode: 'E', now: 20 });
    expect(failed.status).toBe('failed');
    expect(failed.error).toBe('late failure');
    expect(failed.errorCode).toBe('E');
    expect(failed.updatedAt).toBe(20);
  });

  it('uses Date.now when no now option is supplied', () => {
    const before = Date.now();
    const finished = finalizeRun(baseState(), 'success');
    expect(finished.updatedAt).toBeGreaterThanOrEqual(before);
    expect(finished.updatedAt).toBeLessThanOrEqual(Date.now());
  });
});

describe('hasAgentProgress', () => {
  it('is false for empty timelines and optimistic user echoes only', () => {
    expect(hasAgentProgress([])).toBe(false);
    expect(hasAgentProgress([userItem(), userItem({ id: 'user:2' })])).toBe(false);
  });

  it('is true once any non-user item exists', () => {
    const nonUserItems: TimelineItem[] = [
      { id: 'msg:m1:assistant', type: 'assistant', text: 'hi' },
      { id: 'thinking:m1:0', type: 'thinking', text: 'hmm' },
      { id: 'tool:c', type: 'tool', action: 'read', label: 'Reading file', status: 'running' },
      { id: 'plan:c', type: 'plan', title: 'Task list', steps: [], allCompleted: false },
      { id: 'question:c', type: 'question', title: 'Question', questions: [] },
      { id: 'sub:c', type: 'subagent', callId: 'c', name: 'Sub', status: 'running' },
      { id: 'tool:f', type: 'file', file: { id: 'f', name: 'a.pdf', path: '/a.pdf', url: 'u', kind: 'pdf' } },
      { id: 'err', type: 'error', title: 't', message: 'm' },
      { id: 'ctx', type: 'context_usage', totalTokens: 1, maxTokens: 2 },
      { id: 'cmp', type: 'compacting' },
    ];
    for (const item of nonUserItems) {
      expect(hasAgentProgress([userItem(), item])).toBe(true);
    }
  });
});

describe('describeRunProgress', () => {
  it('returns the starting label for empty or user-only timelines', () => {
    expect(describeRunProgress([])).toBe('Starting the agent…');
    expect(describeRunProgress([userItem()])).toBe('Starting the agent…');
  });

  it('describes each item type', () => {
    expect(describeRunProgress([{ id: 'a', type: 'assistant', text: 'x' }])).toBe('Writing the response…');
    const runningTool: ToolItem = { id: 't', type: 'tool', action: 'read', label: 'Reading src/app.ts', status: 'running' };
    expect(describeRunProgress([runningTool])).toBe('Reading src/app.ts');
    expect(describeRunProgress([{ ...runningTool, status: 'done' }])).toBe('Working on the next step…');
    expect(describeRunProgress([{ ...runningTool, status: 'failed' }])).toBe('Working on the next step…');
    const sub: SubagentItem = { id: 's', type: 'subagent', callId: 'c', name: 'Research', status: 'running' };
    expect(describeRunProgress([sub])).toBe('Sub-agent: Research');
    expect(describeRunProgress([{ ...sub, status: 'done' }])).toBe('Working on the next step…');
    const plan: PlanItem = { id: 'p', type: 'plan', title: 'Task list', steps: [], allCompleted: false };
    expect(describeRunProgress([plan])).toBe('Updating the task list…');
    expect(describeRunProgress([{ ...plan, allCompleted: true }])).toBe('Finishing up…');
    const question: QuestionItem = { id: 'q', type: 'question', title: 'Question', questions: [] };
    expect(describeRunProgress([question])).toBe('Waiting for your answer…');
    const file: FileItem = { id: 'f', type: 'file', file: { id: 'f', name: 'a.pdf', path: '/a.pdf', url: 'u', kind: 'pdf' } };
    expect(describeRunProgress([file])).toBe('Preparing a file…');
    expect(describeRunProgress([{ id: 'th', type: 'thinking', text: 'hmm' }])).toBe('Thinking…');
  });

  it('falls back to Working… for error, context usage and compacting items', () => {
    expect(describeRunProgress([{ id: 'e', type: 'error', title: 't', message: 'm' }])).toBe('Working…');
    const ctx: ContextUsageItem = { id: 'c', type: 'context_usage', totalTokens: 1, maxTokens: 2 };
    expect(describeRunProgress([ctx])).toBe('Working…');
    expect(describeRunProgress([{ id: 'cmp', type: 'compacting' }])).toBe('Working…');
  });

  it('uses the most recent non-user item and skips trailing user echoes', () => {
    const items: TimelineItem[] = [
      { id: 'a', type: 'assistant', text: 'x' },
      { id: 'th', type: 'thinking', text: 'hmm' },
      userItem({ id: 'u2' }),
    ];
    expect(describeRunProgress(items)).toBe('Thinking…');
    expect(describeRunProgress([...items, { id: 'a2', type: 'assistant', text: 'y' }, userItem({ id: 'u3' })])).toBe(
      'Writing the response…',
    );
  });
});

describe('planProgress', () => {
  const plan = (steps: PlanItem['steps']): PlanItem => ({ id: 'p', type: 'plan', title: 'Task list', steps, allCompleted: false });

  it('returns null when there is no plan or the last plan has no steps', () => {
    expect(planProgress([])).toBeNull();
    expect(planProgress([{ id: 'a', type: 'assistant', text: 'x' }])).toBeNull();
    expect(planProgress([plan([])])).toBeNull();
    expect(planProgress([plan([{ id: '1', title: 'a', status: 'done' }]), plan([])])).toBeNull();
  });

  it('computes the done ratio of the last plan', () => {
    const steps: PlanItem['steps'] = [
      { id: '1', title: 'a', status: 'done' },
      { id: '2', title: 'b', status: 'done' },
      { id: '3', title: 'c', status: 'active' },
      { id: '4', title: 'd', status: 'failed' },
    ];
    expect(planProgress([plan(steps)])).toBe(0.5);
    expect(planProgress([plan(steps), plan([{ id: '1', title: 'only', status: 'pending' }])])).toBe(0);
    expect(planProgress([plan([{ id: '1', title: 'only', status: 'done' }])])).toBe(1);
    expect(planProgress([userItem(), plan(steps), { id: 'a', type: 'assistant', text: 'x' }])).toBe(0.5);
  });
});

/* --- fast-check permutation properties -------------------------------------- */

type FrameDesc =
  | { kind: 'thinking'; text: string }
  | { kind: 'assistant'; text: string }
  | { kind: 'delta'; delta: string }
  | { kind: 'tool_action'; action: 'read' | 'command' | 'todo'; text: string }
  | { kind: 'tool_result'; action: 'read_completed' | 'read_failed'; text: string }
  | { kind: 'user_text'; text: string };

const DESC_ARB: fc.Arbitrary<FrameDesc> = fc.oneof(
  fc.record({ kind: fc.constant('thinking' as const), text: fc.string({ minLength: 1, maxLength: 8 }) }),
  fc.record({ kind: fc.constant('assistant' as const), text: fc.string({ minLength: 1, maxLength: 8 }) }),
  fc.record({ kind: fc.constant('delta' as const), delta: fc.string({ maxLength: 6 }) }),
  fc.record({
    kind: fc.constant('tool_action' as const),
    action: fc.constantFrom('read' as const, 'command' as const, 'todo' as const),
    text: fc.string({ maxLength: 8 }),
  }),
  fc.record({
    kind: fc.constant('tool_result' as const),
    action: fc.constantFrom('read_completed' as const, 'read_failed' as const),
    text: fc.string({ maxLength: 8 }),
  }),
  fc.record({ kind: fc.constant('user_text' as const), text: fc.string({ minLength: 1, maxLength: 8 }) }),
);

const TERMINAL_ARB: fc.Arbitrary<StreamEvent | null> = fc.option(
  fc.oneof(
    fc.constant<StreamEvent>({ type: 'task_ended' }),
    fc
      .record({
        message: fc.string({ minLength: 1, maxLength: 10 }),
        code: fc.option(fc.constantFrom('rate_limit', 'server_error'), { nil: undefined }),
      })
      .map(({ message, code }): StreamEvent => ({
        type: 'error',
        message,
        code,
        retryable: code === 'rate_limit',
      })),
  ),
  { nil: null },
);

function toFrame(id: number, desc: FrameDesc): StreamFrame {
  switch (desc.kind) {
    case 'thinking':
      return wireFrame(id, { type: 'thinking', text: desc.text, message_id: `m${String(id)}` });
    case 'assistant':
      return wireFrame(id, { type: 'assistant', text: desc.text, message_id: `m${String(id)}` });
    case 'delta':
      return deltaFrame(id, 'shared_msg', desc.delta);
    case 'tool_action':
      return wireFrame(id, {
        type: 'tool_action',
        action: desc.action,
        text: desc.text,
        tool_use_id: `call_${String(id)}`,
        message_id: `m${String(id)}`,
      });
    case 'tool_result':
      return wireFrame(id, {
        type: 'tool_result',
        action: desc.action,
        text: desc.text,
        tool_use_id: `call_${String(id)}`,
        message_id: `m${String(id)}`,
      });
    case 'user_text':
      return wireFrame(id, { type: 'user', text: desc.text, message_id: `m${String(id)}` });
  }
}

function runFrames(frames: readonly StreamFrame[], now: number): RunState {
  let state = baseState();
  for (const next of frames) state = applyStreamFrame(state, next, now);
  return state;
}

function pickFrames(descs: readonly FrameDesc[], terminal: StreamEvent | null): StreamFrame[] {
  const frames = descs.map((desc, index) => toFrame(index + 1, desc));
  if (terminal) frames.push(frame(frames.length + 1, terminal));
  return frames;
}

describe('streamReducer properties', () => {
  it('any permutation of unique contiguous frames yields the same final state as sequential order', () => {
    fc.assert(
      fc.property(
        fc.array(DESC_ARB, { maxLength: 7 }),
        TERMINAL_ARB,
        fc.array(fc.integer({ min: 0, max: 99 }), { minLength: 7, maxLength: 7 }),
        (descs, terminal, keys) => {
          const frames = pickFrames(descs, terminal);
          const sequential = runFrames(frames, 5000);
          const keyed = frames.map((item, index) => ({ item, key: keys[index] ?? 0, index }));
          keyed.sort((left, right) => left.key - right.key || left.index - right.index);
          const permuted = runFrames(
            keyed.map((entry) => entry.item),
            5000,
          );
          expect(permuted).toEqual(sequential);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('interleaved duplicate frames do not change the final state', () => {
    fc.assert(
      fc.property(
        fc.array(DESC_ARB, { maxLength: 6 }),
        TERMINAL_ARB,
        fc.array(fc.integer({ min: 0, max: 99 }), { minLength: 6, maxLength: 6 }),
        fc.array(fc.integer({ min: 0, max: 99 }), { maxLength: 4 }),
        (descs, terminal, keys, dupKeys) => {
          const frames = pickFrames(descs, terminal);
          const sequential = runFrames(frames, 7000);
          const keyed = frames.map((item, index) => ({ item, key: keys[index] ?? 0, index }));
          keyed.sort((left, right) => left.key - right.key || left.index - right.index);
          const sequence = keyed.map((entry) => entry.item);
          if (sequence.length > 0) {
            for (const dupKey of dupKeys) {
              const duplicate = sequence[dupKey % sequence.length];
              if (duplicate) sequence.splice(dupKey % (sequence.length + 1), 0, duplicate);
            }
          }
          expect(runFrames(sequence, 7000)).toEqual(sequential);
        },
      ),
      { numRuns: 100 },
    );
  });
});
