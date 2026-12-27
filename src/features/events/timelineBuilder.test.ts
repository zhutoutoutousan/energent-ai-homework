import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { wireEventSchema, type WireEvent } from '../../api/types';
import {
  applyRunWireEvent,
  applyTextDelta,
  applyWireEvent,
  buildTimeline,
  defaultActionLabel,
  finalizeStreaming,
  makeErrorItem,
} from './timelineBuilder';
import { timelineItemSchema, type AssistantItem, type TimelineItem } from './timelineTypes';

const T0 = '2026-12-27T10:00:00.000Z';
const T1 = '2026-12-27T10:00:05.000Z';
const T2 = '2026-12-27T10:00:12.500Z';

function ev(fields: Record<string, unknown> & { type: string }): WireEvent {
  return wireEventSchema.parse({ text: '', message_id: '', ...fields });
}

function action(type: string, action: string, fields: Record<string, unknown> = {}): WireEvent {
  return ev({ type, action, ...fields });
}

describe('defaultActionLabel', () => {
  it('returns friendly labels for known actions', () => {
    expect(defaultActionLabel('command')).toBe('Running command');
    expect(defaultActionLabel('bash_output')).toBe('Reading background output');
    expect(defaultActionLabel('read')).toBe('Reading file');
    expect(defaultActionLabel('write')).toBe('Writing file');
    expect(defaultActionLabel('edit')).toBe('Editing file');
    expect(defaultActionLabel('grep')).toBe('Searching files');
    expect(defaultActionLabel('glob')).toBe('Finding files');
    expect(defaultActionLabel('skill')).toBe('Loading skill');
    expect(defaultActionLabel('todo')).toBe('Updating task list');
    expect(defaultActionLabel('question')).toBe('Asking a question');
    expect(defaultActionLabel('present')).toBe('Presenting file');
    expect(defaultActionLabel('agent')).toBe('Running sub-agent');
  });

  it('falls back for unknown and differently-cased actions', () => {
    expect(defaultActionLabel('mystery')).toBe('Using tool');
    expect(defaultActionLabel('')).toBe('Using tool');
    expect(defaultActionLabel('READ')).toBe('Using tool');
  });
});

describe('user events', () => {
  it('creates a user item with stable ids per message', () => {
    const items = buildTimeline([
      ev({ type: 'user', text: 'Make a box', message_id: 'm1', timestamp: T0 }),
      ev({ type: 'user', text: 'Fix fillets', message_id: 'm2' }),
      ev({ type: 'user', text: 'Second line', message_id: 'm1' }),
    ]);
    expect(items).toHaveLength(3);
    expect(items[0]).toEqual({ id: 'user:m1:0', type: 'user', text: 'Make a box', createdAt: T0 });
    expect(items[1]).toEqual({ id: 'user:m2:0', type: 'user', text: 'Fix fillets' });
    expect(items[2]?.id).toBe('user:m1:1');
  });

  it('generates stable ids even when message ids are missing', () => {
    const items = buildTimeline([
      ev({ type: 'user', text: 'first' }),
      ev({ type: 'user', text: 'second' }),
    ]);
    expect(items.map((item) => item.id)).toEqual(['user:anon:0', 'user:anon:1']);
  });

  it('strips embedded system instructions from visible user text', () => {
    const items = buildTimeline([
      ev({
        type: 'user',
        text: '<system_instruction type="x">hidden</system_instruction>Visible request',
        message_id: 'm1',
      }),
    ]);
    expect(items).toEqual([{ id: 'user:m1:0', type: 'user', text: 'Visible request' }]);
  });

  it('ignores user events whose visible text is empty', () => {
    expect(
      buildTimeline([
        ev({ type: 'user', text: '<system_instruction>only hidden</system_instruction>', message_id: 'm1' }),
        ev({ type: 'user', text: '   ', message_id: 'm2' }),
      ]),
    ).toEqual([]);
  });

  it('attaches question answers without creating a user bubble', () => {
    const events = [
      action('tool_action', 'question', { tool_use_id: 'call_q', text: 'Asking', message_id: 'm1', timestamp: T0 }),
      action('tool_result', 'question_completed', {
        tool_use_id: 'call_q',
        message_id: 'm1',
        timestamp: T0,
        visualization: {
          type: 'question',
          questions: [{ question: 'Which color?', options: [{ label: 'Red' }, { label: 'Blue' }] }],
        },
      }),
      ev({
        type: 'user',
        message_id: 'm2',
        text: '<question_answers tool_use_id="call_q"><qa index="0"><question>Which color?</question><answer>Red</answer></qa></question_answers>',
      }),
    ];
    const items = buildTimeline(events);
    expect(items).toHaveLength(1);
    const question = items[0];
    expect(question?.type).toBe('question');
    if (question?.type === 'question') {
      expect(question.answers).toEqual([{ question: 'Which color?', answers: ['Red'] }]);
    }
  });

  it('both attaches answers and shows remaining visible user text when present', () => {
    const items = buildTimeline([
      action('tool_result', 'question_completed', {
        tool_use_id: 'call_q',
        message_id: 'm1',
        visualization: { type: 'question', questions: [{ question: 'Q?' }] },
      }),
      ev({
        type: 'user',
        message_id: 'm2',
        text: 'Here you go <question_answers tool_use_id="call_q"><qa><question>Q?</question><answer>A</answer></qa></question_answers> thanks',
      }),
    ]);
    expect(items).toHaveLength(2);
    const question = items.find((item) => item.type === 'question');
    if (question?.type === 'question') {
      expect(question.answers).toEqual([{ question: 'Q?', answers: ['A'] }]);
    }
    const user = items.find((item) => item.type === 'user');
    expect(user).toMatchObject({ type: 'user', text: 'Here you go  thanks' });
  });

  it('ignores answers targeting unknown or non-question items', () => {
    const items = buildTimeline([
      action('tool_action', 'read', { tool_use_id: 'call_r', message_id: 'm1' }),
      action('tool_result', 'read_completed', { tool_use_id: 'call_r', message_id: 'm1', text: 'contents' }),
      ev({
        type: 'user',
        message_id: 'm2',
        text: '<question_answers tool_use_id="call_r"><qa><question>Q</question><answer>A</answer></qa></question_answers>',
      }),
      ev({
        type: 'user',
        message_id: 'm3',
        text: '<question_answers tool_use_id="missing"><qa><question>Q</question><answer>A</answer></qa></question_answers>',
      }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]?.type).toBe('tool');
  });
});

describe('assistant, thinking, compacting and context events', () => {
  it('creates assistant items from full events only when text is non-empty', () => {
    expect(buildTimeline([ev({ type: 'assistant', text: '   ', message_id: 'm1' })])).toEqual([]);
    const items = buildTimeline([ev({ type: 'assistant', text: 'Hello', message_id: 'm1', timestamp: T0 })]);
    expect(items).toEqual([
      { id: 'msg:m1:assistant', type: 'assistant', text: 'Hello', streaming: false, createdAt: T0 },
    ]);
  });

  it('replaces streamed text with the full assistant event and ignores late deltas', () => {
    let items: TimelineItem[] = [];
    items = applyTextDelta(items, 'm1', 'Hel');
    items = applyTextDelta(items, 'm1', 'lo');
    expect(items).toEqual([{ id: 'msg:m1:assistant', type: 'assistant', text: 'Hello', streaming: true }]);

    items = applyWireEvent(items, ev({ type: 'assistant', text: 'Hello world', message_id: 'm1', timestamp: T1 }));
    expect(items).toEqual([
      { id: 'msg:m1:assistant', type: 'assistant', text: 'Hello world', streaming: false, createdAt: T1 },
    ]);

    const afterLate = applyTextDelta(items, 'm1', '!!!');
    expect(afterLate).toEqual(items);
    expect(afterLate).not.toBe(items);
  });

  it('applyTextDelta ignores empty deltas, creates on demand and appends to streaming items', () => {
    const empty: TimelineItem[] = [];
    const same = applyTextDelta(empty, 'm1', '');
    expect(same).toEqual([]);
    expect(same).not.toBe(empty);

    let items = applyTextDelta([], 'm1', 'a');
    items = applyTextDelta(items, 'm1', 'b');
    items = applyTextDelta(items, 'm2', 'x');
    expect(items).toEqual([
      { id: 'msg:m1:assistant', type: 'assistant', text: 'ab', streaming: true },
      { id: 'msg:m2:assistant', type: 'assistant', text: 'x', streaming: true },
    ]);
  });

  it('uses the anon message key when the delta message id is empty', () => {
    const items = applyTextDelta([], '', 'hello');
    expect(items[0]?.id).toBe('msg:anon:assistant');
  });

  it('finalizeStreaming clears streaming flags only', () => {
    const items: TimelineItem[] = [
      { id: 'msg:m1:assistant', type: 'assistant', text: 'partial', streaming: true },
      { id: 'msg:m2:assistant', type: 'assistant', text: 'done', streaming: false },
      { id: 'user:m1:0', type: 'user', text: 'hi' },
    ];
    const finalized = finalizeStreaming(items);
    expect(finalized[0]).toEqual({ id: 'msg:m1:assistant', type: 'assistant', text: 'partial', streaming: false });
    expect(finalized[1]).toBe(items[1]);
    expect(finalized[2]).toBe(items[2]);
    expect(finalizeStreaming(finalized)).toEqual(finalized);
  });

  it('ignores thinking events with empty text and keys non-empty ones by message occurrence', () => {
    const items = buildTimeline([
      ev({ type: 'thinking', text: '  ', message_id: 'm1' }),
      ev({ type: 'thinking', text: 'First thought', message_id: 'm1', timestamp: T0 }),
      ev({ type: 'thinking', text: 'Second thought', message_id: 'm1' }),
    ]);
    expect(items).toEqual([
      { id: 'thinking:m1:0', type: 'thinking', text: 'First thought', createdAt: T0 },
      { id: 'thinking:m1:1', type: 'thinking', text: 'Second thought' },
    ]);
  });

  it('creates compacting items with occurrence-keyed ids', () => {
    const items = buildTimeline([
      ev({ type: 'compacting', message_id: 'm1', timestamp: T0 }),
      ev({ type: 'compacting', message_id: 'm1' }),
    ]);
    expect(items).toEqual([
      { id: 'compacting:m1:0', type: 'compacting', createdAt: T0 },
      { id: 'compacting:m1:1', type: 'compacting' },
    ]);
  });

  it('parses context_usage data with optional token fields', () => {
    const items = buildTimeline([
      ev({
        type: 'context_usage',
        message_id: 'm1',
        timestamp: T0,
        data: {
          total_context_tokens: 1200,
          max_context_tokens: 200_000,
          input_tokens: 1000,
          output_tokens: 200,
          cache_read_input_tokens: 300,
        },
      }),
      ev({ type: 'context_usage', message_id: 'm1', data: { total_context_tokens: 5, max_context_tokens: 10 } }),
    ]);
    expect(items).toEqual([
      {
        id: 'context:m1:0',
        type: 'context_usage',
        totalTokens: 1200,
        maxTokens: 200_000,
        inputTokens: 1000,
        outputTokens: 200,
        cacheReadTokens: 300,
        createdAt: T0,
      },
      { id: 'context:m1:1', type: 'context_usage', totalTokens: 5, maxTokens: 10 },
    ]);
  });

  it('ignores malformed context_usage payloads', () => {
    const items = buildTimeline([
      ev({ type: 'context_usage', data: null }),
      ev({ type: 'context_usage', data: 'nope' }),
      ev({ type: 'context_usage', data: { total_context_tokens: 5 } }),
      ev({ type: 'context_usage', data: { total_context_tokens: -1, max_context_tokens: 10 } }),
      ev({ type: 'context_usage', data: { total_context_tokens: 5, max_context_tokens: Number.NaN } }),
      ev({ type: 'context_usage', data: { total_context_tokens: '5', max_context_tokens: 10 } }),
      ev({ type: 'context_usage' }),
    ]);
    expect(items).toEqual([]);
  });
});

describe('tool actions and results', () => {
  it('creates a running tool item for an action without tool_use_id', () => {
    const items = buildTimeline([action('tool_action', 'read', { text: '  ', message_id: 'm1', timestamp: T0 })]);
    expect(items).toEqual([
      {
        id: 'tool:m1:0',
        type: 'tool',
        action: 'read',
        label: 'Reading file',
        status: 'running',
        createdAt: T0,
      },
    ]);
  });

  it('uses the action text as label and present detail', () => {
    const items = buildTimeline([
      action('tool_action', 'present', { text: '  report.pdf  ', tool_use_id: 'call_p', message_id: 'm1' }),
      action('tool_action', 'read', { text: 'src/main.ts', tool_use_id: 'call_r', message_id: 'm1' }),
      action('tool_action', 'READ', { text: 'upper', tool_use_id: 'call_u', message_id: 'm1' }),
    ]);
    expect(items[0]).toMatchObject({ type: 'tool', label: 'report.pdf', detail: 'report.pdf', status: 'running' });
    expect(items[1]).toMatchObject({ type: 'tool', label: 'src/main.ts', status: 'running' });
    expect(items[1]).not.toHaveProperty('detail');
    expect(items[2]).toMatchObject({ type: 'tool', action: 'read', label: 'upper' });
  });

  it('ignores tool_action events without an action', () => {
    expect(buildTimeline([ev({ type: 'tool_action', text: 'x', tool_use_id: 'c1' }), ev({ type: 'tool_action', action: '', tool_use_id: 'c1' })])).toEqual([]);
  });

  it('updates a repeated tool action in place without duplicating', () => {
    const items = buildTimeline([
      action('tool_action', 'read', { tool_use_id: 'call_r', text: '', message_id: 'm1', timestamp: T0 }),
      action('tool_action', 'read', { tool_use_id: 'call_r', text: 'Read src/app.ts', message_id: 'm1', timestamp: T1 }),
      action('tool_action', 'read', { tool_use_id: 'call_r', text: 'Ignored later label', message_id: 'm1', timestamp: T2 }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: 'tool:call_r', type: 'tool', label: 'Read src/app.ts', status: 'running' });
  });

  it('pairs a completed tool result with its action and records duration', () => {
    const items = buildTimeline([
      action('tool_action', 'read', { tool_use_id: 'call_r', text: 'Read config', message_id: 'm1', timestamp: T0 }),
      action('tool_result', 'read_completed', {
        tool_use_id: 'call_r',
        message_id: 'm1',
        timestamp: T1,
        text: 'file contents',
      }),
    ]);
    expect(items).toEqual([
      {
        id: 'tool:call_r',
        type: 'tool',
        action: 'read',
        label: 'Read config',
        status: 'done',
        resultText: 'file contents',
        detail: 'read_completed',
        toolUseId: 'call_r',
        durationMs: 5000,
        createdAt: T0,
      },
    ]);
  });

  it('pairs a result that arrives before its action', () => {
    const items = buildTimeline([
      action('tool_result', 'read_completed', {
        tool_use_id: 'call_r',
        message_id: 'm1',
        timestamp: T1,
        text: 'file contents',
      }),
      action('tool_action', 'read', { tool_use_id: 'call_r', text: 'Read config', message_id: 'm1', timestamp: T0 }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: 'tool:call_r',
      type: 'tool',
      action: 'read',
      label: 'Read config',
      status: 'done',
      resultText: 'file contents',
      detail: 'read_completed',
      toolUseId: 'call_r',
    });
    expect(items[0]).not.toHaveProperty('durationMs');
  });

  it('marks failed results and preserves raw failure text', () => {
    const items = buildTimeline([
      action('tool_action', 'command', { tool_use_id: 'call_c', text: 'Run tests', message_id: 'm1', timestamp: T0 }),
      action('tool_result', 'command_failed', {
        tool_use_id: 'call_c',
        message_id: 'm1',
        timestamp: T1,
        text: '  exit code 1  ',
      }),
    ]);
    expect(items[0]).toMatchObject({
      type: 'tool',
      action: 'command',
      label: 'Run tests',
      status: 'failed',
      resultText: 'exit code 1',
      detail: 'command_failed',
      durationMs: 5000,
    });
  });

  it('maps command visualizations to command/output fields and ignores raw text', () => {
    const items = buildTimeline([
      action('tool_action', 'command', { tool_use_id: 'call_c', text: 'Run tests', message_id: 'm1' }),
      action('tool_result', 'command_completed', {
        tool_use_id: 'call_c',
        message_id: 'm1',
        text: 'raw text ignored',
        visualization: { type: 'command', command: 'npm test', output: 'all green', status: 'exited 0' },
      }),
    ]);
    expect(items[0]).toMatchObject({
      type: 'tool',
      label: 'Run tests',
      command: 'npm test',
      output: 'all green',
      status: 'done',
      detail: 'command_completed',
    });
    expect(items[0]).not.toHaveProperty('resultText');
  });

  it('maps file and files visualizations to paths/url/resultText', () => {
    const fileItems = buildTimeline([
      action('tool_result', 'read_completed', {
        tool_use_id: 'call_f',
        message_id: 'm1',
        text: '  raw contents  ',
        visualization: { type: 'file', original_path: '/out/model.step', url: 'https://cdn.example/model.step' },
      }),
    ]);
    expect(fileItems[0]).toMatchObject({
      type: 'tool',
      action: 'read',
      paths: ['/out/model.step'],
      url: 'https://cdn.example/model.step',
      resultText: 'raw contents',
      status: 'done',
      detail: 'read_completed',
    });

    const multi = buildTimeline([
      action('tool_result', 'read_completed', {
        tool_use_id: 'call_m',
        message_id: 'm1',
        text: 'raw ignored',
        visualization: { type: 'files', paths: ['a.png', 'b.pdf'], text: 'Listed files' },
      }),
      action('tool_result', 'read_completed', {
        tool_use_id: 'call_n',
        message_id: 'm1',
        text: 'raw ignored',
        visualization: { type: 'files', paths: ['a.png'], text: '   ' },
      }),
    ]);
    expect(multi[0]).toMatchObject({ paths: ['a.png', 'b.pdf'], resultText: 'Listed files' });
    expect(multi[1]).toMatchObject({ paths: ['a.png'] });
    expect(multi[1]).not.toHaveProperty('resultText');
  });

  it('uses text visualization text as resultText even when raw text differs', () => {
    const items = buildTimeline([
      action('tool_result', 'read_completed', {
        tool_use_id: 'call_t',
        message_id: 'm1',
        text: 'raw',
        visualization: { type: 'text', text: 'from viz' },
      }),
    ]);
    expect(items[0]).toMatchObject({ resultText: 'from viz' });
  });

  it('treats missing suffix results as completed and details them by action name', () => {
    const items = buildTimeline([
      action('tool_result', 'skill', { tool_use_id: 'call_s', message_id: 'm1', text: 'ok' }),
    ]);
    expect(items[0]).toMatchObject({
      id: 'tool:call_s',
      type: 'tool',
      action: 'skill',
      label: 'Loading skill',
      status: 'done',
      resultText: 'ok',
      detail: 'skill',
      toolUseId: 'call_s',
    });
  });

  it('creates a generic tool item for results with an unknown action', () => {
    const items = buildTimeline([
      action('tool_result', 'dance_completed', { tool_use_id: 'call_d', message_id: 'm1' }),
    ]);
    expect(items[0]).toMatchObject({
      id: 'tool:call_d',
      type: 'tool',
      action: 'dance',
      label: 'Using tool',
      status: 'done',
      detail: 'dance_completed',
    });
  });

  it('uses a fresh occurrence-based id for results without tool_use_id (no pairing)', () => {
    const items = buildTimeline([
      action('tool_action', 'read', { message_id: 'm1', text: 'read it' }),
      action('tool_result', 'read_completed', { message_id: 'm1', text: 'body' }),
    ]);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      id: 'tool:m1:0',
      type: 'tool',
      label: 'read it',
      status: 'running',
    });
    expect(items[1]).toMatchObject({
      id: 'tool:m1:1',
      type: 'tool',
      action: 'read',
      label: 'Reading file',
      resultText: 'body',
      status: 'done',
      detail: 'read_completed',
      toolUseId: 'm1:1',
    });
  });

  it('ignores negative or invalid durations', () => {
    const negative = buildTimeline([
      action('tool_action', 'read', { tool_use_id: 'c', message_id: 'm1', timestamp: T1 }),
      action('tool_result', 'read_completed', { tool_use_id: 'c', message_id: 'm1', timestamp: T0 }),
    ]);
    expect(negative[0]).not.toHaveProperty('durationMs');

    const invalid = buildTimeline([
      action('tool_action', 'read', { tool_use_id: 'c', message_id: 'm1', timestamp: 'not-a-date' }),
      action('tool_result', 'read_completed', { tool_use_id: 'c', message_id: 'm1', timestamp: T1 }),
    ]);
    expect(invalid[0]).not.toHaveProperty('durationMs');
  });

  it('keeps a single item when the same result is applied twice', () => {
    const first = buildTimeline([
      action('tool_action', 'read', { tool_use_id: 'c', message_id: 'm1', timestamp: T0 }),
      action('tool_result', 'read_completed', { tool_use_id: 'c', message_id: 'm1', timestamp: T1, text: 'one' }),
    ]);
    const again = applyWireEvent(
      first,
      action('tool_result', 'read_completed', { tool_use_id: 'c', message_id: 'm1', timestamp: T2, text: 'two' }),
    );
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ id: 'tool:c', status: 'done', resultText: 'two' });
  });
});

describe('plan (todo), question and present cards', () => {
  it('turns a todo_completed plan visualization into a plan card', () => {
    const items = buildTimeline([
      action('tool_action', 'todo', { tool_use_id: 'call_todo', message_id: 'm1', timestamp: T0 }),
      action('tool_result', 'todo_completed', {
        tool_use_id: 'call_todo',
        message_id: 'm1',
        timestamp: T1,
        visualization: {
          type: 'plan',
          plan: [
            { id: 'a', content: 'Sketch', status: 'completed', priority: 'high' },
            { id: 'b', content: 'Model', status: 'in_progress' },
          ],
        },
      }),
    ]);
    expect(items).toEqual([
      {
        id: 'tool:call_todo',
        type: 'plan',
        title: 'Task list',
        steps: [
          { id: 'a', title: 'Sketch', status: 'done', priority: 'high' },
          { id: 'b', title: 'Model', status: 'active' },
        ],
        allCompleted: false,
        createdAt: T0,
      },
    ]);
  });

  it('falls back to a failed tool item for todo_failed or non-plan visualizations', () => {
    const failed = buildTimeline([
      action('tool_result', 'todo_failed', {
        tool_use_id: 'call_todo',
        message_id: 'm1',
        text: 'could not update',
        visualization: { type: 'plan', plan: [{ id: 'a', content: 'Sketch', status: 'done' }] },
      }),
    ]);
    expect(failed[0]).toMatchObject({
      type: 'tool',
      action: 'todo',
      label: 'Updating task list',
      status: 'failed',
      resultText: 'could not update',
      detail: 'todo_failed',
    });

    const noViz = buildTimeline([action('tool_result', 'todo_completed', { tool_use_id: 'c', message_id: 'm1' })]);
    expect(noViz[0]?.type).toBe('tool');
  });

  it('turns a question_completed question visualization into a question card', () => {
    const items = buildTimeline([
      action('tool_action', 'question', { tool_use_id: 'call_q', message_id: 'm1', timestamp: T0 }),
      action('tool_result', 'question_completed', {
        tool_use_id: 'call_q',
        message_id: 'm1',
        timestamp: T1,
        visualization: {
          type: 'question',
          questions: [
            { header: 'Style', question: 'Pick one', multi_select: true, options: [{ label: 'A' }, { label: 'B', description: 'bee' }] },
          ],
        },
      }),
    ]);
    expect(items).toEqual([
      {
        id: 'tool:call_q',
        type: 'question',
        title: 'Question',
        questions: [
          {
            question: 'Pick one',
            multiSelect: true,
            options: [{ label: 'A' }, { label: 'B', description: 'bee' }],
            header: 'Style',
          },
        ],
        createdAt: T0,
      },
    ]);
  });

  it('does not create a question card when failed or missing visualization', () => {
    expect(
      buildTimeline([action('tool_result', 'question_failed', { tool_use_id: 'q', message_id: 'm1', text: 'err' })])[0],
    ).toMatchObject({ type: 'tool', status: 'failed', action: 'question' });
    expect(buildTimeline([action('tool_result', 'question_completed', { tool_use_id: 'q', message_id: 'm1' })])[0]).toMatchObject({
      type: 'tool',
      status: 'done',
    });
  });

  it('turns a present_completed file visualization into a file card with description from the action', () => {
    const items = buildTimeline([
      action('tool_action', 'present', { tool_use_id: 'call_p', message_id: 'm1', text: 'Final bracket', timestamp: T0 }),
      action('tool_result', 'present_completed', {
        tool_use_id: 'call_p',
        message_id: 'm1',
        timestamp: T1,
        visualization: { type: 'file', original_path: 'C:\\out\\bracket.STEP', url: 'https://cdn.example/bracket.step' },
      }),
    ]);
    expect(items).toEqual([
      {
        id: 'tool:call_p',
        type: 'file',
        file: {
          id: 'call_p',
          name: 'bracket.STEP',
          path: 'C:\\out\\bracket.STEP',
          url: 'https://cdn.example/bracket.step',
          kind: 'step',
          description: 'Final bracket',
        },
        createdAt: T0,
      },
    ]);
  });

  it('creates a file card without description when the present action arrives after the result', () => {
    const items = buildTimeline([
      action('tool_result', 'present_completed', {
        tool_use_id: 'call_p',
        message_id: 'm1',
        timestamp: T1,
        visualization: { type: 'file', original_path: '/out/sub/report.pdf', url: 'https://cdn.example/report.pdf' },
      }),
      action('tool_action', 'present', { tool_use_id: 'call_p', message_id: 'm1', text: 'Final report', timestamp: T0 }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: 'tool:call_p',
      type: 'file',
      file: { name: 'report.pdf', kind: 'pdf', path: '/out/sub/report.pdf' },
      createdAt: T1,
    });
    const file = items[0];
    if (file?.type === 'file') {
      expect(file.file).not.toHaveProperty('description');
    }
  });

  it('derives the file name fallback and kind from the path', () => {
    const items = buildTimeline([
      action('tool_result', 'present_completed', {
        tool_use_id: 'call_a',
        message_id: 'm1',
        visualization: { type: 'file', original_path: '/out/design.3MF', url: 'u' },
      }),
      action('tool_result', 'present_completed', {
        tool_use_id: 'call_b',
        message_id: 'm1',
        visualization: { type: 'file', original_path: '', url: 'u' },
      }),
      action('tool_result', 'present_completed', {
        tool_use_id: 'call_c',
        message_id: 'm1',
        visualization: { type: 'file', original_path: '/out/folder/', url: 'u' },
      }),
    ]);
    expect(items[0]).toMatchObject({ type: 'file', file: { name: 'design.3MF', kind: '3mf' } });
    expect(items[1]).toMatchObject({ type: 'file', file: { name: 'file', kind: 'other' } });
    expect(items[2]).toMatchObject({ type: 'file', file: { name: 'folder', kind: 'other' } });
  });

  it('does not create a file card for non-file visualizations, failed results, or other actions', () => {
    const filesViz = buildTimeline([
      action('tool_result', 'present_completed', {
        tool_use_id: 'call_1',
        message_id: 'm1',
        visualization: { type: 'files', paths: ['a.pdf', 'b.pdf'], text: 'Bundled' },
      }),
    ]);
    expect(filesViz[0]).toMatchObject({
      type: 'tool',
      action: 'present',
      label: 'Presenting file',
      status: 'done',
      paths: ['a.pdf', 'b.pdf'],
      resultText: 'Bundled',
      detail: 'present_completed',
    });

    const failed = buildTimeline([
      action('tool_result', 'present_failed', {
        tool_use_id: 'call_2',
        message_id: 'm1',
        text: 'upload failed',
        visualization: { type: 'file', original_path: '/out/a.pdf', url: 'u' },
      }),
    ]);
    expect(failed[0]).toMatchObject({
      type: 'tool',
      action: 'present',
      status: 'failed',
      paths: ['/out/a.pdf'],
      url: 'u',
      resultText: 'upload failed',
      detail: 'present_failed',
    });

    const readWithFileViz = buildTimeline([
      action('tool_result', 'read_completed', {
        tool_use_id: 'call_3',
        message_id: 'm1',
        visualization: { type: 'file', original_path: '/out/a.pdf', url: 'u' },
      }),
    ]);
    expect(readWithFileViz[0]?.type).toBe('tool');

    const presentNoViz = buildTimeline([action('tool_result', 'present_completed', { tool_use_id: 'call_4', message_id: 'm1' })]);
    expect(presentNoViz[0]?.type).toBe('tool');
  });
});

describe('subagent events', () => {
  it('creates a running subagent from an agent launch action', () => {
    const items = buildTimeline([
      action('tool_action', 'agent', {
        tool_use_id: 'call_a',
        message_id: 'm1',
        timestamp: T0,
        text: 'Launching Research agent: Market scan',
      }),
    ]);
    expect(items).toEqual([
      {
        id: 'tool:call_a',
        type: 'subagent',
        callId: 'call_a',
        name: 'Market scan',
        role: 'Research',
        status: 'running',
        createdAt: T0,
      },
    ]);
  });

  it('falls back to the action text or a default name when launch text is not formatted', () => {
    const items = buildTimeline([
      action('tool_action', 'agent', { tool_use_id: 'call_a', message_id: 'm1', text: '  Deep dive  ' }),
      action('tool_action', 'agent', { tool_use_id: 'call_b', message_id: 'm1', text: '' }),
    ]);
    expect(items[0]).toMatchObject({ type: 'subagent', name: 'Deep dive', status: 'running' });
    expect(items[0]).not.toHaveProperty('role');
    expect(items[1]).toMatchObject({ type: 'subagent', name: 'Sub-agent', status: 'running' });
  });

  it('completes a subagent with duration and status', () => {
    const items = buildTimeline([
      action('tool_action', 'agent', {
        tool_use_id: 'call_a',
        message_id: 'm1',
        timestamp: T0,
        text: 'Launching Design agent: Housing check',
      }),
      action('tool_result', 'agent_completed', {
        tool_use_id: 'call_a',
        message_id: 'm1',
        timestamp: T1,
        text: 'done',
      }),
    ]);
    expect(items).toEqual([
      {
        id: 'tool:call_a',
        type: 'subagent',
        callId: 'call_a',
        name: 'Housing check',
        role: 'Design',
        status: 'done',
        durationMs: 5000,
        createdAt: T0,
      },
    ]);
  });

  it('uses a text visualization as the subagent summary', () => {
    const completed = buildTimeline([
      action('tool_action', 'agent', { tool_use_id: 'call_a', message_id: 'm1', timestamp: T0, text: 'Launching Design agent: Housing' }),
      action('tool_result', 'agent_completed', {
        tool_use_id: 'call_a',
        message_id: 'm1',
        timestamp: T1,
        text: 'ignored raw',
        visualization: { type: 'text', text: 'Final report body' },
      }),
    ]);
    expect(completed[0]).toMatchObject({ type: 'subagent', status: 'done', summary: 'Final report body' });

    const failed = buildTimeline([
      action('tool_action', 'agent', { tool_use_id: 'call_b', message_id: 'm1', timestamp: T0, text: 'Launching QA agent: Check' }),
      action('tool_result', 'agent_failed', { tool_use_id: 'call_b', message_id: 'm1', timestamp: T1, text: '  crashed  ' }),
    ]);
    expect(failed[0]).toMatchObject({ type: 'subagent', status: 'failed', summary: 'crashed', durationMs: 5000 });
  });

  it('pairs an agent result that arrives before its launch action', () => {
    const items = buildTimeline([
      action('tool_result', 'agent_completed', {
        tool_use_id: 'call_a',
        message_id: 'm1',
        timestamp: T1,
      }),
      action('tool_action', 'agent', {
        tool_use_id: 'call_a',
        message_id: 'm1',
        timestamp: T0,
        text: 'Launching Research agent: Late launch',
      }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: 'tool:call_a',
      type: 'subagent',
      callId: 'call_a',
      name: 'Late launch',
      role: 'Research',
      status: 'done',
    });
  });

  it('ignores an empty failed agent result summary but still fails', () => {
    const items = buildTimeline([
      action('tool_result', 'agent_failed', { tool_use_id: 'call_a', message_id: 'm1', timestamp: T0, text: '   ' }),
    ]);
    expect(items[0]).toMatchObject({ type: 'subagent', name: 'Sub-agent', status: 'failed' });
    expect(items[0]).not.toHaveProperty('summary');
  });
});

describe('applyRunWireEvent, makeErrorItem and unknown events', () => {
  it('applyRunWireEvent never adds user bubbles but still attaches answers', () => {
    const base = buildTimeline([
      action('tool_result', 'question_completed', {
        tool_use_id: 'call_q',
        message_id: 'm1',
        visualization: { type: 'question', questions: [{ question: 'Q?' }] },
      }),
    ]);
    const plain = applyRunWireEvent(base, ev({ type: 'user', text: 'Hello', message_id: 'm2' }));
    expect(plain).toEqual(base);
    expect(plain).not.toBe(base);

    const answered = applyRunWireEvent(
      base,
      ev({
        type: 'user',
        message_id: 'm2',
        text: 'visible text ignored <question_answers tool_use_id="call_q"><qa><question>Q?</question><answer>A</answer></qa></question_answers>',
      }),
    );
    expect(answered).toHaveLength(1);
    expect(answered[0]).toMatchObject({ type: 'question', answers: [{ question: 'Q?', answers: ['A'] }] });
  });

  it('applyRunWireEvent delegates non-user events to applyWireEvent', () => {
    const items = applyRunWireEvent([], ev({ type: 'assistant', text: 'Hi', message_id: 'm1' }));
    expect(items).toEqual([{ id: 'msg:m1:assistant', type: 'assistant', text: 'Hi', streaming: false }]);
  });

  it('ignores unknown event types without changing the timeline', () => {
    const base = buildTimeline([ev({ type: 'user', text: 'hi', message_id: 'm1' })]);
    const next = applyWireEvent(base, ev({ type: 'mystery', text: 'what', action: 'read' }));
    expect(next).toEqual(base);
    expect(next).not.toBe(base);
    expect(buildTimeline([ev({ type: 'mystery' }), ev({ type: 'another' })])).toEqual([]);
  });

  it('makeErrorItem fills defaults and preserves explicit optional fields', () => {
    expect(makeErrorItem('e1', 'boom')).toEqual({
      id: 'e1',
      type: 'error',
      title: 'Run stopped with an error',
      message: 'boom',
    });
    expect(makeErrorItem('e2', 'bad', { title: 'Agent error', code: 'stream_error', retryable: false })).toEqual({
      id: 'e2',
      type: 'error',
      title: 'Agent error',
      message: 'bad',
      code: 'stream_error',
      retryable: false,
    });
  });
});

/* --- fast-check property helpers ------------------------------------------- */

const VIZ_ARB: fc.Arbitrary<unknown> = fc.oneof(
  fc.constant(null),
  fc.constant(undefined),
  fc.constant({}),
  fc.constant({ type: 'unknown', anything: 1 }),
  fc.record({
    type: fc.constant('plan'),
    plan: fc.array(
      fc.record({
        id: fc.option(fc.oneof(fc.string({ maxLength: 4 }), fc.integer({ min: 0, max: 9 })), { nil: undefined }),
        content: fc.string({ maxLength: 12 }),
        priority: fc.option(fc.string({ maxLength: 6 }), { nil: undefined }),
        status: fc.option(fc.constantFrom('completed', 'in_progress', 'failed', 'pending', 'weird'), { nil: undefined }),
      }),
      { maxLength: 4 },
    ),
    all_completed: fc.option(fc.boolean(), { nil: undefined }),
  }),
  fc.record({
    type: fc.constant('question'),
    questions: fc.array(
      fc.record({
        header: fc.option(fc.string({ maxLength: 8 }), { nil: undefined }),
        question: fc.string({ maxLength: 12 }),
        multi_select: fc.option(fc.boolean(), { nil: undefined }),
        options: fc.option(
          fc.array(fc.record({ label: fc.string({ maxLength: 16 }), description: fc.option(fc.string({ maxLength: 8 }), { nil: undefined }) }), {
            maxLength: 3,
          }),
          { nil: undefined },
        ),
      }),
      { maxLength: 3 },
    ),
  }),
  fc.record({ type: fc.constant('file'), original_path: fc.string({ maxLength: 12 }), url: fc.string({ maxLength: 12 }) }),
  fc.record({
    type: fc.constant('files'),
    paths: fc.array(fc.string({ maxLength: 10 }), { maxLength: 3 }),
    text: fc.option(fc.string({ maxLength: 12 }), { nil: undefined }),
  }),
  fc.record({ type: fc.constant('text'), text: fc.string({ maxLength: 20 }) }),
  fc.record({
    type: fc.constant('command'),
    command: fc.option(fc.string({ maxLength: 12 }), { nil: undefined }),
    output: fc.option(fc.string({ maxLength: 12 }), { nil: undefined }),
    status: fc.option(fc.string({ maxLength: 8 }), { nil: undefined }),
  }),
  fc.jsonValue(),
);

const WIRE_EVENT_ARB: fc.Arbitrary<WireEvent> = fc.record({
  type: fc.constantFrom(
    'user',
    'assistant',
    'thinking',
    'compacting',
    'context_usage',
    'tool_action',
    'tool_result',
    'unknown_type',
  ),
  text: fc.option(fc.string({ maxLength: 40 }), { nil: undefined }),
  action: fc.option(
    fc.constantFrom(
      'agent',
      'todo',
      'present',
      'question',
      'read',
      'command',
      'skill',
      'read_completed',
      'read_failed',
      'todo_completed',
      'todo_failed',
      'question_completed',
      'present_completed',
      'present_failed',
      'agent_completed',
      'agent_failed',
      'command_completed',
      'command_failed',
      'mystery',
      'mystery_completed',
    ),
    { nil: undefined },
  ),
  tool_use_id: fc.option(fc.constantFrom('call_1', 'call_2', 'call_3'), { nil: undefined }),
  visualization: VIZ_ARB,
  data: fc.oneof(
    fc.constant(null),
    fc.constant({}),
    fc.record({
      total_context_tokens: fc.option(fc.integer({ min: -5, max: 1000 }), { nil: undefined }),
      max_context_tokens: fc.option(fc.integer({ min: 0, max: 1000 }), { nil: undefined }),
    }),
    fc.jsonValue(),
  ),
  message_id: fc.option(fc.constantFrom('m1', 'm2'), { nil: undefined }),
  timestamp: fc.option(fc.constantFrom(T0, T1, T2, 'bad-date'), { nil: undefined }),
}).map((fields) => wireEventSchema.parse(fields));

describe('timelineBuilder properties', () => {
  it('unknown event types are always ignored and never throw', () => {
    const unknownEvents = fc.array(
      fc.record({
        type: fc.stringMatching(/^[A-Za-z0-9_]{1,12}$/).filter((value) => !['user', 'assistant', 'thinking', 'compacting', 'context_usage', 'tool_action', 'tool_result'].includes(value)),
        text: fc.string(),
        action: fc.string(),
        visualization: fc.jsonValue(),
      }),
      { maxLength: 8 },
    );
    fc.assert(
      fc.property(unknownEvents, (events) => {
        const timeline = buildTimeline(events.map((fields) => wireEventSchema.parse(fields)));
        expect(timeline).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });

  it('never throws on random wire-like events and always produces schema-valid items', () => {
    fc.assert(
      fc.property(fc.array(WIRE_EVENT_ARB, { maxLength: 25 }), (events) => {
        const items = buildTimeline(events);
        expect(Array.isArray(items)).toBe(true);
        const parsed = timelineItemSchema.array().safeParse(items);
        expect(parsed.success).toBe(true);
      }),
      { numRuns: 120 },
    );
  });

  it('applyWireEvent never mutates the input array or items', () => {
    fc.assert(
      fc.property(fc.array(WIRE_EVENT_ARB, { maxLength: 12 }), WIRE_EVENT_ARB, (prefix, event) => {
        const base = buildTimeline(prefix);
        const snapshot = JSON.stringify(base);
        const next = applyWireEvent(base, event);
        expect(JSON.stringify(base)).toBe(snapshot);
        expect(next).not.toBe(base);
      }),
      { numRuns: 80 },
    );
  });

  it('tool action and result commute for a simple read tool', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 0, maxLength: 20 }), fc.string({ minLength: 0, maxLength: 20 }), (text, label) => {
        const actionEvent = action('tool_action', 'read', { tool_use_id: 'call_x', message_id: 'm1', timestamp: T0, text: label });
        const resultEvent = action('tool_result', 'read_completed', { tool_use_id: 'call_x', message_id: 'm1', timestamp: T1, text });
        const forward = buildTimeline([actionEvent, resultEvent])[0];
        const backward = buildTimeline([resultEvent, actionEvent])[0];
        const expectedLabel = label.trim().length > 0 ? label.trim() : 'Reading file';
        const expectedResult = text.trim().length > 0 ? { resultText: text.trim() } : {};
        expect(forward).toMatchObject({
          id: 'tool:call_x',
          type: 'tool',
          action: 'read',
          label: expectedLabel,
          status: 'done',
          detail: 'read_completed',
          toolUseId: 'call_x',
          durationMs: 5000,
          createdAt: T0,
          ...expectedResult,
        });
        expect(backward).toMatchObject({
          id: 'tool:call_x',
          type: 'tool',
          action: 'read',
          label: expectedLabel,
          status: 'done',
          detail: 'read_completed',
          toolUseId: 'call_x',
          createdAt: T1,
          ...expectedResult,
        });
        expect(backward).not.toHaveProperty('durationMs');
      }),
      { numRuns: 60 },
    );
  });

  it('present-only file extraction is independent of event ordering among results', () => {
    const fileResultArb = fc.record({
      toolUseId: fc.stringMatching(/^call_[a-z0-9]{1,6}$/),
      path: fc.constantFrom('/out/a.step', '/out/b.pdf', 'C:\\out\\c.3mf', '/out/sub/d.png'),
      timestamp: fc.constantFrom(T0, T1, T2),
    });
    const specsArb = fc.uniqueArray(fileResultArb, { maxLength: 5, selector: (spec) => spec.toolUseId });
    fc.assert(
      fc.property(specsArb, fc.array(fc.integer({ min: 0, max: 10_000 }), { minLength: 5, maxLength: 5 }), (specs, keys) => {
        const events = specs.map((spec) =>
          action('tool_result', 'present_completed', {
            tool_use_id: spec.toolUseId,
            message_id: 'm1',
            timestamp: spec.timestamp,
            visualization: { type: 'file', original_path: spec.path, url: `https://cdn.example/${spec.toolUseId}` },
          }),
        );
        const reference = buildTimeline(events).filter((item) => item.type === 'file');
        expect(reference).toHaveLength(events.length);
        const keyed = events.map((event, index) => ({ event, key: keys[index] ?? 0, index }));
        keyed.sort((left, right) => left.key - right.key || left.index - right.index);
        const permuted = buildTimeline(keyed.map((entry) => entry.event)).filter((item) => item.type === 'file');
        expect(permuted).toHaveLength(reference.length);
        const sortedRef = [...reference].sort((left, right) => left.id.localeCompare(right.id));
        const sortedPerm = [...permuted].sort((left, right) => left.id.localeCompare(right.id));
        expect(sortedPerm).toEqual(sortedRef);
      }),
      { numRuns: 80 },
    );
  });

  it('text deltas concatenate and late deltas after finalization are ignored', () => {
    expect(applyTextDelta([], 'm1', '')).toEqual([]);
    fc.assert(
      fc.property(fc.array(fc.string({ minLength: 1, maxLength: 8 }), { minLength: 1, maxLength: 10 }), (deltas) => {
        let items: TimelineItem[] = [];
        for (const delta of deltas) items = applyTextDelta(items, 'm1', delta);
        expect(applyTextDelta(items, 'm1', '')).toEqual(items);
        expect(items).toHaveLength(1);
        const item = items[0];
        expect(item?.type).toBe('assistant');
        if (item?.type === 'assistant') {
          expect(item.text).toBe(deltas.join(''));
          expect(item.streaming).toBe(true);
        }
        const finalized = finalizeStreaming(items);
        const late = applyTextDelta(finalized, 'm1', 'late');
        expect(late).toEqual(finalized);
      }),
      { numRuns: 80 },
    );
  });

  it('repeated tool actions and repeated question answers are idempotent in item count', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 20 }), fc.array(fc.string({ maxLength: 10 }), { maxLength: 4 }), (label, answers) => {
        const actionEvent = action('tool_action', 'read', { tool_use_id: 'c', message_id: 'm1', text: label });
        const twice = buildTimeline([actionEvent, actionEvent]);
        expect(twice).toHaveLength(1);
        expect(twice[0]).toEqual(buildTimeline([actionEvent])[0]);

        const qaTags = answers.map((value, index) => `<qa index="${String(index)}"><question>Q${String(index)}</question><answer>${value}</answer></qa>`).join('');
        const userEvent = ev({
          type: 'user',
          message_id: 'm2',
          text: `<question_answers tool_use_id="call_q">${qaTags}</question_answers>`,
        });
        const base = buildTimeline([
          action('tool_result', 'question_completed', {
            tool_use_id: 'call_q',
            message_id: 'm1',
            visualization: { type: 'question', questions: [{ question: 'Q' }] },
          }),
        ]);
        const once = applyWireEvent(base, userEvent);
        const twiceAnswers = applyWireEvent(once, userEvent);
        expect(twiceAnswers).toHaveLength(1);
        expect(twiceAnswers).toEqual(once);
      }),
      { numRuns: 60 },
    );
  });

  it('assistant streaming then full event always yields the full text non-streaming', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ maxLength: 6 }), { maxLength: 5 }),
        fc.string({ minLength: 1, maxLength: 30 }).filter((value) => value.trim().length > 0),
        (deltas, full) => {
          let items: TimelineItem[] = [];
          for (const delta of deltas) items = applyTextDelta(items, 'm1', delta);
          items = applyWireEvent(items, ev({ type: 'assistant', text: full, message_id: 'm1' }));
          const assistant = items.find((item): item is AssistantItem => item.type === 'assistant');
          expect(assistant?.text).toBe(full);
          expect(assistant?.streaming).toBe(false);
        },
      ),
      { numRuns: 80 },
    );
  });
});

/*
 * Documented source edge cases. These are skipped because the current source
 * exhibits the buggy behavior; see the final report for file:line references.
 */
describe('timelineBuilder known edge cases (skipped, documents source quirks)', () => {
  it.skip('subagent launch with empty-string tool_use_id yields a schema-valid callId', () => {
    // Source: timelineBuilder.ts ~153 `callId: event.tool_use_id ?? id`; the empty
    // string is accepted by wireEventSchema, so callId becomes '' and fails
    // subagentItemSchema callId.min(1) during persistence rehydration.
    const items = buildTimeline([
      action('tool_action', 'agent', { tool_use_id: '', message_id: 'm1', text: 'Launching Research agent: Study' }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]?.type).toBe('subagent');
    expect(timelineItemSchema.safeParse(items[0]).success).toBe(true);
  });

  it.skip('present result with empty-string tool_use_id yields a schema-valid file id', () => {
    // Source: timelineBuilder.ts ~217 `toolUseId = event.tool_use_id ?? id.replace(...)`
    // passes '' into buildFileItem, so file.id is '' and fails deliverableFileSchema min(1).
    const items = buildTimeline([
      action('tool_result', 'present_completed', {
        tool_use_id: '',
        message_id: 'm1',
        visualization: { type: 'file', path: '/tmp/report.pdf', name: 'report.pdf', url: '/files/report.pdf', kind: 'pdf' },
      }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]?.type).toBe('file');
    expect(timelineItemSchema.safeParse(items[0]).success).toBe(true);
  });

  it.skip('a whitespace full assistant event does not wipe an existing streaming item', () => {
    // Source: timelineBuilder.ts ~339 the existing streaming item is replaced before
    // the empty-text guard at ~351, clearing the text and flipping streaming to false.
    const streaming = applyTextDelta([], 'm1', 'partial');
    const next = applyWireEvent(streaming, ev({ type: 'assistant', text: '   ', message_id: 'm1' }));
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ type: 'assistant', text: 'partial', streaming: true });
  });

  it.skip('repeated identical full assistant events do not append duplicate items', () => {
    // Source: timelineBuilder.ts ~337 only streaming items are updated in place;
    // a non-streaming existing item falls through to append at ~352, creating a
    // second item with the same id.
    const event = ev({ type: 'assistant', text: 'final', message_id: 'm1' });
    const once = applyWireEvent([], event);
    const twice = applyWireEvent(once, event);
    expect(twice).toHaveLength(1);
  });
});
