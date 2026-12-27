import type { WireEvent } from '../../api/types';
import { kindFromFilename } from '../../lib/format';
import type {
  AssistantItem,
  ContextUsageItem,
  ErrorItem,
  FileKind,
  FileItem,
  PlanItem,
  PlanStep,
  QuestionItem,
  SubagentItem,
  ThinkingItem,
  TimelineItem,
  ToolItem,
  UserItem,
} from './timelineTypes';
import { parseQuestionAnswers, stripSystemInstructions } from './userText';
import { parseVisualization, type ParsedVisualization } from './visualizations';

/* ---------------------------------------------------------------------------
 * Pure builder that turns the flat wire event stream into ordered timeline
 * items. Used for history pages, subagent steps and live streamed events, so
 * the same wire sequence always renders identically everywhere.
 *
 * Rules:
 *  - Render in array order (timestamps are unreliable on the wire).
 *  - tool_action / tool_result pair by tool_use_id, whatever their order.
 *  - Ids are stable across pagination: keyed by message id + occurrence.
 *  - Unknown event types, actions and visualization shapes are ignored.
 * ------------------------------------------------------------------------- */

const ACTION_LABELS: Record<string, string> = {
  command: 'Running command',
  bash_output: 'Reading background output',
  read: 'Reading file',
  write: 'Writing file',
  edit: 'Editing file',
  grep: 'Searching files',
  glob: 'Finding files',
  skill: 'Loading skill',
  todo: 'Updating task list',
  question: 'Asking a question',
  present: 'Presenting file',
  agent: 'Running sub-agent',
};

export function defaultActionLabel(action: string): string {
  return ACTION_LABELS[action] ?? 'Using tool';
}

function fallbackId(items: readonly TimelineItem[], prefix: string): string {
  const base = `${prefix}:`;
  let count = 0;
  for (const item of items) {
    if (item.id.startsWith(base)) count += 1;
  }
  return `${base}${String(count)}`;
}

function byMessageId(prefix: string, messageId: string, items: readonly TimelineItem[]): string {
  return fallbackId(items, `${prefix}:${messageId || 'anon'}`);
}

function messageKey(event: WireEvent): string {
  return event.message_id || 'anon';
}

function basename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] ?? trimmed;
}

function parseTimestamp(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

function durationBetween(startIso: string | undefined, endIso: string | undefined): number | undefined {
  const start = parseTimestamp(startIso);
  const end = parseTimestamp(endIso);
  if (start === undefined || end === undefined) return undefined;
  const delta = end - start;
  return delta >= 0 ? delta : undefined;
}

function parseSubagentLaunch(text: string): { name: string; role: string | undefined } {
  const match = /^Launching\s+(.+?)\s+agent:\s*(.+)$/i.exec(text.trim());
  if (match) return { role: match[1], name: match[2] ?? text };
  const name = text.trim();
  return { name: name.length > 0 ? name : 'Sub-agent', role: undefined };
}

function resultSummary(viz: ParsedVisualization | null, raw: string): string | undefined {
  if (viz?.kind === 'text') return viz.text;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function buildFileItem(
  id: string,
  toolUseId: string,
  viz: Extract<ParsedVisualization, { kind: 'file' }>,
  description: string | undefined,
  createdAt: string | undefined,
): FileItem {
  const name = basename(viz.path) || 'file';
  const kind: FileKind = kindFromFilename(name);
  return {
    id,
    type: 'file',
    file: {
      id: toolUseId,
      name,
      path: viz.path,
      url: viz.url,
      kind,
      ...(description ? { description } : {}),
    },
    ...(createdAt ? { createdAt } : {}),
  };
}

function resultFields(viz: ParsedVisualization | null, rawText: string): Partial<ToolItem> {
  if (viz?.kind === 'command') {
    return {
      ...(viz.command !== undefined ? { command: viz.command } : {}),
      ...(viz.output !== undefined ? { output: viz.output } : {}),
    };
  }
  if (viz?.kind === 'text') return { resultText: viz.text };
  if (viz?.kind === 'file') {
    const trimmed = rawText.trim();
    return { paths: [viz.path], url: viz.url, ...(trimmed.length > 0 ? { resultText: trimmed } : {}) };
  }
  if (viz?.kind === 'files') {
    const hasText = viz.text !== undefined && viz.text.trim().length > 0;
    return { paths: viz.paths, ...(hasText ? { resultText: viz.text } : {}) };
  }
  const trimmed = rawText.trim();
  return trimmed.length > 0 ? { resultText: trimmed } : {};
}

function createFromAction(event: WireEvent, action: string, id: string, text: string): TimelineItem {
  const createdAt = event.timestamp;
  if (action === 'agent') {
    const { name, role } = parseSubagentLaunch(text);
    const item: SubagentItem = {
      id,
      type: 'subagent',
      callId: event.tool_use_id ?? id,
      name,
      status: 'running',
      ...(role ? { role } : {}),
      ...(createdAt ? { createdAt } : {}),
    };
    return item;
  }
  const trimmed = text.trim();
  const item: ToolItem = {
    id,
    type: 'tool',
    action,
    label: trimmed.length > 0 ? trimmed : defaultActionLabel(action),
    status: 'running',
    ...(event.tool_use_id ? { toolUseId: event.tool_use_id } : {}),
    ...(action === 'present' && trimmed.length > 0 ? { detail: trimmed } : {}),
    ...(createdAt ? { createdAt } : {}),
  };
  return item;
}

function updateFromAction(existing: TimelineItem, action: string, text: string, event: WireEvent): TimelineItem {
  const trimmed = text.trim();
  const createdAt = existing.createdAt ?? event.timestamp;
  if (existing.type === 'subagent') {
    const { name, role } = parseSubagentLaunch(text);
    const keepName = existing.name !== 'Sub-agent';
    const nextRole = existing.role ?? role;
    const resolvedCallId = existing.callId.length > 0 ? existing.callId : (event.tool_use_id ?? '');
    return {
      ...existing,
      name: keepName ? existing.name : name,
      ...(nextRole ? { role: nextRole } : {}),
      callId: resolvedCallId.length > 0 ? resolvedCallId : existing.id,
      ...(createdAt ? { createdAt } : {}),
    };
  }
  if (existing.type === 'tool') {
    const wasDefault = existing.label === defaultActionLabel(action) || existing.label === defaultActionLabel(existing.action);
    const label = wasDefault && trimmed.length > 0 ? trimmed : existing.label;
    const toolUseId = existing.toolUseId ?? event.tool_use_id;
    const detail = action === 'present' && trimmed.length > 0 ? trimmed : existing.detail;
    return {
      ...existing,
      label,
      ...(detail ? { detail } : {}),
      ...(toolUseId ? { toolUseId } : {}),
      ...(createdAt ? { createdAt } : {}),
    };
  }
  return existing;
}

function settleResult(
  existing: TimelineItem | undefined,
  id: string,
  event: WireEvent,
  baseAction: string,
  resultAction: string,
  failed: boolean,
  viz: ParsedVisualization | null,
  rawText: string,
): TimelineItem {
  const toolUseId = event.tool_use_id ?? id.replace(/^tool:/, '');
  const action = existing?.type === 'tool' ? existing.action : baseAction;
  const createdAt = existing?.createdAt ?? event.timestamp;
  const durationMs = existing ? durationBetween(existing.createdAt, event.timestamp) : undefined;

  if (action === 'agent') {
    const sub = existing?.type === 'subagent' ? existing : undefined;
    const launched = sub ? { name: sub.name, role: sub.role } : parseSubagentLaunch('');
    const summary = resultSummary(viz, failed ? rawText : '');
    const item: SubagentItem = {
      id,
      type: 'subagent',
      callId: sub?.callId ?? toolUseId,
      name: launched.name,
      ...(launched.role ? { role: launched.role } : {}),
      status: failed ? 'failed' : 'done',
      ...(summary !== undefined ? { summary } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(createdAt ? { createdAt } : {}),
    };
    return item;
  }

  if (!failed && action === 'todo' && viz?.kind === 'plan') {
    const steps: PlanStep[] = viz.steps;
    const item: PlanItem = {
      id,
      type: 'plan',
      title: 'Task list',
      steps,
      allCompleted: viz.allCompleted,
      ...(createdAt ? { createdAt } : {}),
    };
    return item;
  }

  if (!failed && action === 'question' && viz?.kind === 'question') {
    const prior = existing?.type === 'question' ? existing : undefined;
    const item: QuestionItem = {
      id,
      type: 'question',
      title: 'Question',
      questions: viz.questions,
      ...(prior?.answers ? { answers: prior.answers } : {}),
      ...(createdAt ? { createdAt } : {}),
    };
    return item;
  }

  if (!failed && action === 'present' && viz?.kind === 'file') {
    const description =
      existing?.type === 'file' ? existing.file.description : existing?.type === 'tool' ? existing.detail : undefined;
    return buildFileItem(id, toolUseId, viz, description, createdAt);
  }

  const toolBase: ToolItem =
    existing?.type === 'tool'
      ? existing
      : {
          id,
          type: 'tool',
          action,
          label: defaultActionLabel(action),
          status: 'running',
          ...(toolUseId ? { toolUseId } : {}),
          ...(createdAt ? { createdAt } : {}),
        };
  const wasDefault = toolBase.label === defaultActionLabel(action);
  const fields = resultFields(viz, rawText);
  const failedText = failed && fields.resultText === undefined && rawText.trim().length > 0 ? rawText.trim() : undefined;
  return {
    ...toolBase,
    action,
    label: wasDefault ? defaultActionLabel(action) : toolBase.label,
    status: failed ? 'failed' : 'done',
    ...fields,
    ...(failedText !== undefined ? { resultText: failedText } : {}),
    detail: resultAction,
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(createdAt ? { createdAt } : {}),
  };
}

function applyQuestionAnswers(items: readonly TimelineItem[], event: WireEvent): TimelineItem[] | null {
  let next: TimelineItem[] | null = null;
  for (const block of parseQuestionAnswers(event.text)) {
    if (!block.toolUseId) continue;
    const targetId = `tool:${block.toolUseId}`;
    const current: readonly TimelineItem[] = next ?? items;
    const idx = current.findIndex((item) => item.id === targetId);
    if (idx === -1) continue;
    const existing = current[idx];
    if (existing?.type !== 'question') continue;
    const updated: QuestionItem = { ...existing, answers: block.answers };
    const copy: TimelineItem[] = [...current];
    copy[idx] = updated;
    next = copy;
  }
  return next;
}

function applyUserEvent(items: readonly TimelineItem[], event: WireEvent): TimelineItem[] {
  const next = applyQuestionAnswers(items, event);
  const withoutAnswers = event.text.replace(/<question_answers\b[\s\S]*?<\/question_answers>/gi, '');
  const visible = stripSystemInstructions(withoutAnswers);
  if (visible.length === 0) return next ?? [...items];

  const current = next ?? items;
  const item: UserItem = {
    id: byMessageId('user', event.message_id, current),
    type: 'user',
    text: visible,
    ...(event.timestamp ? { createdAt: event.timestamp } : {}),
  };
  return [...current, item];
}

function applyAssistantEvent(items: readonly TimelineItem[], event: WireEvent): TimelineItem[] {
  const id = `msg:${messageKey(event)}:assistant`;
  const idx = items.findIndex((item) => item.id === id);
  if (idx !== -1) {
    const existing = items[idx];
    if (existing?.type === 'assistant' && existing.streaming !== false) {
      const updated: AssistantItem = {
        ...existing,
        text: event.text,
        streaming: false,
        ...(event.timestamp ? { createdAt: event.timestamp } : {}),
      };
      const copy = items.slice();
      copy[idx] = updated;
      return copy;
    }
  }
  if (event.text.trim().length === 0) return [...items];
  const item: AssistantItem = {
    id,
    type: 'assistant',
    text: event.text,
    streaming: false,
    ...(event.timestamp ? { createdAt: event.timestamp } : {}),
  };
  return [...items, item];
}

function applyThinkingEvent(items: readonly TimelineItem[], event: WireEvent): TimelineItem[] {
  if (event.text.trim().length === 0) return [...items];
  const item: ThinkingItem = {
    id: byMessageId('thinking', event.message_id, items),
    type: 'thinking',
    text: event.text,
    ...(event.timestamp ? { createdAt: event.timestamp } : {}),
  };
  return [...items, item];
}

function applyContextUsageEvent(items: readonly TimelineItem[], event: WireEvent): TimelineItem[] {
  if (typeof event.data !== 'object' || event.data === null) return [...items];
  const data = event.data as Record<string, unknown>;
  const num = (key: string): number | undefined => {
    const value = data[key];
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
  };
  const totalTokens = num('total_context_tokens');
  const maxTokens = num('max_context_tokens');
  if (totalTokens === undefined || maxTokens === undefined) return [...items];
  const inputTokens = num('input_tokens');
  const outputTokens = num('output_tokens');
  const cacheReadTokens = num('cache_read_input_tokens');
  const item: ContextUsageItem = {
    id: byMessageId('context', event.message_id, items),
    type: 'context_usage',
    totalTokens,
    maxTokens,
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
    ...(event.timestamp ? { createdAt: event.timestamp } : {}),
  };
  return [...items, item];
}

function applyToolActionEvent(items: readonly TimelineItem[], event: WireEvent): TimelineItem[] {
  const action = (event.action ?? '').toLowerCase();
  if (action.length === 0) return [...items];
  const id = event.tool_use_id ? `tool:${event.tool_use_id}` : byMessageId('tool', event.message_id, items);
  const idx = items.findIndex((item) => item.id === id);
  if (idx === -1) return [...items, createFromAction(event, action, id, event.text)];
  const existing = items[idx];
  if (!existing) return [...items];
  const updated = updateFromAction(existing, action, event.text, event);
  if (updated === existing) return [...items];
  const copy = items.slice();
  copy[idx] = updated;
  return copy;
}

function applyToolResultEvent(items: readonly TimelineItem[], event: WireEvent): TimelineItem[] {
  const resultAction = (event.action ?? '').toLowerCase();
  const failed = resultAction.endsWith('_failed');
  const baseAction = resultAction.replace(/_(completed|failed)$/, '');
  const id = event.tool_use_id ? `tool:${event.tool_use_id}` : byMessageId('tool', event.message_id, items);
  const idx = items.findIndex((item) => item.id === id);
  const existing = idx === -1 ? undefined : items[idx];
  const viz = parseVisualization(event.visualization);
  const settled = settleResult(existing, id, event, baseAction, resultAction || baseAction, failed, viz, event.text);
  if (idx === -1) return [...items, settled];
  const copy = items.slice();
  copy[idx] = settled;
  return copy;
}

/** Applies one wire event to a timeline (pure; returns a new array). */
export function applyWireEvent(items: readonly TimelineItem[], event: WireEvent): TimelineItem[] {
  switch (event.type) {
    case 'user':
      return applyUserEvent(items, event);
    case 'assistant':
      return applyAssistantEvent(items, event);
    case 'thinking':
      return applyThinkingEvent(items, event);
    case 'compacting': {
      const item: TimelineItem = {
        id: byMessageId('compacting', event.message_id, items),
        type: 'compacting',
        ...(event.timestamp ? { createdAt: event.timestamp } : {}),
      };
      return [...items, item];
    }
    case 'context_usage':
      return applyContextUsageEvent(items, event);
    case 'tool_action':
      return applyToolActionEvent(items, event);
    case 'tool_result':
      return applyToolResultEvent(items, event);
    default:
      return [...items];
  }
}

/**
 * Applies a wire event that arrived on a live run stream. `user` events only
 * carry question answers here — the user's own turn is already shown by the
 * optimistic echo, so no second user bubble is created.
 */
export function applyRunWireEvent(items: readonly TimelineItem[], event: WireEvent): TimelineItem[] {
  if (event.type === 'user') {
    return applyQuestionAnswers(items, event) ?? [...items];
  }
  return applyWireEvent(items, event);
}

/** Builds the full timeline for a list of wire events (history or subagent). */
export function buildTimeline(events: readonly WireEvent[]): TimelineItem[] {
  let items: TimelineItem[] = [];
  for (const event of events) {
    items = applyWireEvent(items, event);
  }
  return items;
}

/** Appends streamed text to the streaming assistant item, creating it on demand. */
export function applyTextDelta(items: readonly TimelineItem[], messageId: string, delta: string): TimelineItem[] {
  if (delta.length === 0) return [...items];
  const id = `msg:${messageId || 'anon'}:assistant`;
  const idx = items.findIndex((item) => item.id === id);
  if (idx === -1) {
    const item: AssistantItem = { id, type: 'assistant', text: delta, streaming: true };
    return [...items, item];
  }
  const existing = items[idx];
  if (existing?.type !== 'assistant') return [...items];
  // A finalized assistant event already carries the full text; late deltas are noise.
  if (existing.streaming === false) return [...items];
  const updated: AssistantItem = { ...existing, text: existing.text + delta, streaming: true };
  const copy = items.slice();
  copy[idx] = updated;
  return copy;
}

/** Clears streaming flags, e.g. when a run ends or is cancelled mid-sentence. */
export function finalizeStreaming(items: readonly TimelineItem[]): TimelineItem[] {
  const hasStreaming = items.some((item) => item.type === 'assistant' && item.streaming === true);
  if (!hasStreaming) return [...items];
  return items.map((item) => (item.type === 'assistant' && item.streaming === true ? { ...item, streaming: false } : item));
}

export function makeErrorItem(
  id: string,
  message: string,
  options: { title?: string; code?: string; retryable?: boolean } = {},
): ErrorItem {
  return {
    id,
    type: 'error',
    title: options.title ?? 'Run stopped with an error',
    message,
    ...(options.code !== undefined ? { code: options.code } : {}),
    ...(options.retryable !== undefined ? { retryable: options.retryable } : {}),
  };
}
