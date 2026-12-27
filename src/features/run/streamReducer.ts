import type { TaskScenario } from '../../api/types';
import { applyRunWireEvent, applyTextDelta, finalizeStreaming, makeErrorItem } from '../events/timelineBuilder';
import type { TimelineItem } from '../events/timelineTypes';
import type { StreamEvent, StreamFrame } from './frameCodec';

/* ---------------------------------------------------------------------------
 * Pure reducer for a single streamed run.
 *
 * SSE ids give us exactly-once, in-order application:
 *  - frames with id <= lastEventId are duplicates and ignored;
 *  - frames that arrive out of order wait in `buffer` until the contiguous
 *    frontier (lastEventId + 1) reaches them;
 *  - `lastEventId` is always the highest CONTIGUOUS applied id, which is also
 *    the cursor sent back on reconnect.
 * Terminal state (task_ended / error) is sticky: nothing after it is applied.
 * ------------------------------------------------------------------------- */

export type RunStatus = 'running' | 'success' | 'failed' | 'cancelled';

export interface RunState {
  runId: string;
  conversationId: string;
  submitId: string;
  prompt: string;
  scenario: TaskScenario | null;
  status: RunStatus;
  /** Highest contiguous applied SSE event id (reconnect cursor). */
  lastEventId: number;
  /** In-memory only: frames received ahead of the contiguous frontier. */
  buffer: Record<number, StreamEvent | undefined>;
  items: TimelineItem[];
  error: string | null;
  errorCode: string | null;
  createdAt: number;
  updatedAt: number;
  terminalSeen: boolean;
  pending: boolean;
}

export interface CreateRunStateInput {
  runId: string;
  conversationId: string;
  submitId: string;
  prompt: string;
  scenario: TaskScenario | null;
  createdAt: number;
  items: TimelineItem[];
  pending?: boolean;
}

export function createRunState(input: CreateRunStateInput): RunState {
  return {
    runId: input.runId,
    conversationId: input.conversationId,
    submitId: input.submitId,
    prompt: input.prompt,
    scenario: input.scenario,
    status: 'running',
    lastEventId: 0,
    buffer: {},
    items: input.items,
    error: null,
    errorCode: null,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
    terminalSeen: false,
    pending: input.pending === true,
  };
}

function clearPendingFlags(items: readonly TimelineItem[]): TimelineItem[] {
  const hasPending = items.some((item) => item.type === 'user' && item.pending === true);
  if (!hasPending) return [...items];
  return items.map((item) => (item.type === 'user' && item.pending === true ? { ...item, pending: false } : item));
}

/** Moves a run into a terminal state; idempotent once already terminal. */
export function finalizeRun(
  state: RunState,
  status: Exclude<RunStatus, 'running'>,
  options: { error?: string | null; errorCode?: string | null; now?: number } = {},
): RunState {
  if (state.terminalSeen && state.status === status) {
    return { ...state, items: clearPendingFlags(finalizeStreaming(state.items)) };
  }
  return {
    ...state,
    status,
    error: options.error ?? null,
    errorCode: options.errorCode ?? null,
    items: clearPendingFlags(finalizeStreaming(state.items)),
    buffer: {},
    terminalSeen: true,
    pending: false,
    updatedAt: options.now ?? Date.now(),
  };
}

/**
 * Applies one SSE frame. Returns the same object reference when the frame is
 * a duplicate or when the run already reached a terminal state.
 */
export function applyStreamFrame(state: RunState, frame: StreamFrame, now: number): RunState {
  if (state.terminalSeen) return state;
  if (frame.id <= state.lastEventId) return state;
  if (state.buffer[frame.id] !== undefined) return state;

  const buffer: Record<number, StreamEvent | undefined> = { ...state.buffer, [frame.id]: frame.event };
  let lastEventId = state.lastEventId;
  let items = state.items;
  let status: RunStatus = state.status;
  let error = state.error;
  let errorCode = state.errorCode;
  let terminalSeen: boolean = state.terminalSeen;

  while (Object.prototype.hasOwnProperty.call(buffer, lastEventId + 1)) {
    const id = lastEventId + 1;
    const event = buffer[id];
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- buffered frames are consumed once
    delete buffer[id];
    lastEventId = id;
    if (!event || terminalSeen) continue;

    if (event.type === 'wire') {
      items = applyRunWireEvent(items, event.event);
    } else if (event.type === 'text_delta') {
      items = applyTextDelta(items, event.message_id, event.delta);
    } else if (event.type === 'task_ended') {
      status = 'success';
      terminalSeen = true;
      items = finalizeStreaming(items);
    } else {
      status = 'failed';
      terminalSeen = true;
      error = event.message;
      errorCode = event.code ?? 'stream_error';
      const errorItem = makeErrorItem(`stream_error:${String(id)}`, event.message, {
        title: 'Agent error',
        ...(event.code !== undefined ? { code: event.code } : {}),
        ...(event.retryable !== undefined ? { retryable: event.retryable } : {}),
      });
      items = finalizeStreaming([...items, errorItem]);
    }
  }

  return {
    ...state,
    lastEventId,
    buffer: terminalSeen ? {} : buffer,
    items,
    status,
    error,
    errorCode,
    terminalSeen,
    updatedAt: now,
  };
}

/** True once anything other than the optimistic user echo has arrived. */
export function hasAgentProgress(items: readonly TimelineItem[]): boolean {
  return items.some((item) => item.type !== 'user');
}

/** Short human label describing what the agent is currently doing. */
export function describeRunProgress(items: readonly TimelineItem[]): string {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    if (!item || item.type === 'user') continue;
    switch (item.type) {
      case 'assistant':
        return 'Writing the response…';
      case 'tool':
        return item.status === 'running' ? item.label : 'Working on the next step…';
      case 'subagent':
        return item.status === 'running' ? `Sub-agent: ${item.name}` : 'Working on the next step…';
      case 'plan':
        return item.allCompleted ? 'Finishing up…' : 'Updating the task list…';
      case 'question':
        return 'Waiting for your answer…';
      case 'file':
        return 'Preparing a file…';
      case 'thinking':
        return 'Thinking…';
      default:
        return 'Working…';
    }
  }
  return 'Starting the agent…';
}

/** Completion ratio (0..1) for the last plan item, or null when none exists. */
export function planProgress(items: readonly TimelineItem[]): number | null {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    if (item?.type !== 'plan') continue;
    if (item.steps.length === 0) return null;
    const done = item.steps.filter((step) => step.status === 'done').length;
    return done / item.steps.length;
  }
  return null;
}
