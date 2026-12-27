import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { wireEventSchema } from '../../api/types';
import { AgentVitals } from '../../metrics/agentVitals';
import type { StreamFrame } from './frameCodec';
import { RunController, type RunControllerDeps, type SubmitParams } from './runController';
import {
  loadRunState,
  saveConversationRunIds,
  saveRunState,
  setActiveRunId,
} from './runPersistence';
import { INTERRUPTED_MESSAGE, useRunStore } from './runStore';
import type { StreamTaskOptions } from './streamClient';
import type { RunState } from './streamReducer';

type StreamFn = NonNullable<RunControllerDeps['streamFn']>;
type CreateTaskFn = NonNullable<RunControllerDeps['createTask']>;
type StopTaskFn = NonNullable<RunControllerDeps['stopTask']>;

interface StreamCall {
  taskId: string;
  options: StreamTaskOptions;
  resolve: () => void;
  reject: (error: unknown) => void;
}

function makeStreamController() {
  const calls: StreamCall[] = [];
  const streamFn: StreamFn = (taskId, options) =>
    new Promise<void>((resolve, reject) => {
      calls.push({ taskId, options, resolve, reject });
      const onAbort = () => {
        reject(new ApiError('Request aborted.', { code: 'ABORTED', retryable: false }));
      };
      if (options.signal?.aborted) {
        onAbort();
        return;
      }
      options.signal?.addEventListener('abort', onAbort, { once: true });
    });
  return { calls, streamFn };
}

function testVitals(): AgentVitals {
  return new AgentVitals({
    perf: { now: () => 0, mark: () => undefined, measure: () => undefined },
    storage: null,
    requestFrame: (cb) => { cb(); },
    timeOrigin: 0,
  });
}

function createHarness(overrides: Partial<RunControllerDeps> = {}) {
  const stream = makeStreamController();
  const createTask = vi.fn<CreateTaskFn>(() => Promise.resolve({ task_id: 'task_1' }));
  const stopTask = vi.fn<StopTaskFn>(() => Promise.resolve());
  const vitals = testVitals();
  const controller = new RunController({
    vitals,
    streamFn: stream.streamFn,
    createTask,
    stopTask,
    publishFrameMs: 0,
    persistDebounceMs: 0,
    stallMs: 8000,
    backoffBaseMs: 100,
    backoffMaxMs: 1000,
    ...overrides,
  });
  return { controller, stream, createTask, stopTask, vitals };
}

async function flushAsync(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

function assistantFrame(id: number, messageId: string, text: string): StreamFrame {
  return {
    id,
    event: { type: 'wire', event: wireEventSchema.parse({ type: 'assistant', text, message_id: messageId }) },
  };
}

function deltaFrame(id: number, delta: string): StreamFrame {
  return { id, event: { type: 'text_delta', message_id: 'm1', delta } };
}

function seedRunningRun(overrides: Partial<RunState> = {}): RunState {
  const state: RunState = {
    runId: 'task_1',
    conversationId: 'conv_1',
    submitId: 'sub_1',
    prompt: 'Make a box',
    scenario: null,
    status: 'running',
    lastEventId: 2,
    buffer: {},
    items: [
      { id: 'user:1', type: 'user', text: 'Make a box' },
      { id: 'msg:m1:assistant', type: 'assistant', text: 'partial', streaming: true },
    ],
    error: null,
    errorCode: null,
    createdAt: 100,
    updatedAt: 200,
    terminalSeen: false,
    pending: false,
    ...overrides,
  };
  saveRunState(state);
  saveConversationRunIds('conv_1', [state.runId]);
  setActiveRunId('conv_1', state.runId);
  return state;
}

function eventNames(vitals: AgentVitals): string[] {
  return vitals.getEvents().map((event) => event.name);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
  localStorage.clear();
  useRunStore.getState().resetAll();
});

afterEach(() => {
  vi.useRealTimers();
  useRunStore.getState().resetAll();
  localStorage.clear();
});

describe('RunController submit, ack and streaming', () => {
  it('paints an optimistic echo, posts the task, attaches the stream and finalizes a terminal frame', async () => {
    const harness = createHarness();
    const changes = vi.fn();
    harness.controller.setOnRunChange(changes);

    const submitId = harness.controller.submit({
      conversationId: 'conv_1',
      prompt: 'Make a box',
      scenario: 'happy',
    });
    expect(submitId).toMatch(/^sub_/);
    const pending = useRunStore.getState().runs[submitId];
    expect(pending?.pending).toBe(true);
    expect(pending?.items[0]).toMatchObject({ type: 'user', text: 'Make a box', pending: true });
    expect(eventNames(harness.vitals)).toEqual(['task_submit']);
    expect(useRunStore.getState().activeByConversation.conv_1).toBe(submitId);

    await flushAsync();

    const createCall = harness.createTask.mock.calls[0];
    expect(createCall?.[0]).toEqual({ conversation_id: 'conv_1', scenario: 'happy' });
    expect(createCall?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(harness.stream.calls).toHaveLength(1);
    const call = harness.stream.calls[0];
    expect(call?.taskId).toBe('task_1');
    expect(call?.options.lastEventId).toBe(0);
    expect(changes).toHaveBeenCalledTimes(1);
    expect(eventNames(harness.vitals)).toEqual(['task_submit', 'run_started']);

    const store = useRunStore.getState();
    expect(store.runs[submitId]).toBeUndefined();
    expect(store.runs.task_1).toMatchObject({ runId: 'task_1', submitId, pending: false, status: 'running' });
    expect(store.activeByConversation.conv_1).toBe('task_1');
    expect(store.connections.task_1?.status).toBe('connecting');
    expect(loadRunState('task_1')?.lastEventId).toBe(0);
    expect(JSON.parse(localStorage.getItem('energent:conv-runs:conv_1') ?? '[]')).toEqual(['task_1']);

    call?.options.onOpen?.();
    expect(useRunStore.getState().connections.task_1).toMatchObject({
      status: 'open',
      attempt: 0,
      resynced: false,
      error: null,
    });

    call?.options.onFrame(assistantFrame(1, 'm1', 'Hello'));
    expect(useRunStore.getState().runs.task_1?.items[1]).toMatchObject({
      type: 'assistant',
      text: 'Hello',
      streaming: false,
    });
    call?.options.onFrame({ id: 2, event: { type: 'task_ended' } });
    await flushAsync();

    const finished = useRunStore.getState();
    const finalRun = finished.runs.task_1;
    expect(finalRun?.status).toBe('success');
    expect(finalRun?.terminalSeen).toBe(true);
    expect(finalRun?.lastEventId).toBe(2);
    expect(finalRun?.items[1]).toMatchObject({ type: 'assistant', text: 'Hello', streaming: false });
    expect(finished.activeByConversation.conv_1).toBeNull();
    expect(finished.connections.task_1).toMatchObject({ status: 'closed', attempt: 0, error: null });
    expect(changes).toHaveBeenCalledTimes(2);
    expect(eventNames(harness.vitals)).toEqual(['task_submit', 'run_started', 'run_terminal']);
    expect(loadRunState('task_1')).toMatchObject({ status: 'success', terminalSeen: true, lastEventId: 2 });

    call?.resolve();
    await flushAsync();
    expect(changes).toHaveBeenCalledTimes(2);
    expect(eventNames(harness.vitals)).toEqual(['task_submit', 'run_started', 'run_terminal']);
  });

  it('omits scenario from the request body when scenario is null', async () => {
    const harness = createHarness();
    harness.controller.submit({ conversationId: 'conv_1', prompt: 'Plain', scenario: null });
    await flushAsync();
    const createCall = harness.createTask.mock.calls[0];
    expect(createCall?.[0]).toEqual({ conversation_id: 'conv_1' });
    expect(createCall?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(harness.vitals.getEvents()[0]).toMatchObject({ name: 'task_submit', conversationId: 'conv_1' });
    expect(harness.vitals.getEvents()[0]).not.toHaveProperty('scenario');
  });

  it('fails the pending run when createTask rejects with an ApiError', async () => {
    const harness = createHarness();
    harness.createTask.mockRejectedValueOnce(
      new ApiError('Task limit reached', { code: 'HTTP', status: 429, retryable: true }),
    );
    const submitId = harness.controller.submit({ conversationId: 'conv_1', prompt: 'Make a box', scenario: 'burst' });
    await flushAsync();
    const store = useRunStore.getState();
    expect(store.runs[submitId]).toMatchObject({
      status: 'failed',
      pending: false,
      error: 'Task limit reached',
      errorCode: 'submit_failed',
      terminalSeen: true,
    });
    expect(store.runs[submitId]?.items[0]).toMatchObject({ type: 'user', pending: false });
    expect(store.runs[submitId]?.items[1]).toMatchObject({
      type: 'error',
      title: 'Could not start the run',
      message: 'Task limit reached',
      retryable: true,
    });
    expect(store.activeByConversation.conv_1).toBeNull();
    expect(store.connections[submitId]).toMatchObject({ status: 'closed', error: 'Task limit reached', attempt: 0 });
    expect(store.pendingFirstProgress[submitId]).toBeUndefined();
    expect(harness.stream.calls).toHaveLength(0);
    expect(eventNames(harness.vitals)).toEqual(['task_submit']);
    expect(localStorage.getItem(`energent:active-run:conv_1`)).toBeNull();
  });

  it('fails the pending run with a fallback message for non-ApiError create failures', async () => {
    const harness = createHarness();
    harness.createTask.mockRejectedValueOnce(new Error('socket hangup'));
    const submitId = harness.controller.submit({ conversationId: 'conv_1', prompt: 'Make a box', scenario: null });
    await flushAsync();
    const run = useRunStore.getState().runs[submitId];
    expect(run?.status).toBe('failed');
    expect(run?.error).toBe('Could not start the run.');
    expect(useRunStore.getState().connections[submitId]?.error).toBe('Could not start the run.');
  });
});

describe('RunController stopRun and retryRun', () => {
  it('cancels a pending run, aborts createTask and stops the server task if the ack arrives later', async () => {
    const harness = createHarness();
    let capturedSignal: AbortSignal | undefined;
    const resolvers: ((value: { task_id: string }) => void)[] = [];
    harness.createTask.mockImplementationOnce((_body, options) => {
      capturedSignal = options?.signal;
      return new Promise<{ task_id: string }>((resolve) => {
        resolvers.push(resolve);
      });
    });

    const submitId = harness.controller.submit({ conversationId: 'conv_1', prompt: 'Slow start', scenario: null });
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    await harness.controller.stopRun(submitId);
    expect(capturedSignal?.aborted).toBe(true);
    const store = useRunStore.getState();
    expect(store.runs[submitId]).toMatchObject({ status: 'cancelled', pending: false, error: null, terminalSeen: true });
    expect(store.activeByConversation.conv_1).toBeNull();
    expect(eventNames(harness.vitals)).toEqual(['task_submit']);

    resolvers[0]?.({ task_id: 'task_late' });
    await flushAsync();
    expect(harness.stopTask).toHaveBeenCalledWith('task_late');
    expect(harness.stream.calls).toHaveLength(0);
    expect(eventNames(harness.vitals)).toEqual(['task_submit']);
    expect(localStorage.getItem('energent:run:task_late')).toBeNull();
  });

  it('stops a running run locally, aborts the stream and marks it cancelled', async () => {
    const harness = createHarness();
    harness.controller.submit({ conversationId: 'conv_1', prompt: 'Make a box', scenario: 'happy' });
    await flushAsync();
    const call = harness.stream.calls[0];
    call?.options.onOpen?.();
    const attemptSignal = call?.options.signal;
    expect(attemptSignal?.aborted).toBe(false);

    await harness.controller.stopRun('task_1');
    expect(harness.stopTask).toHaveBeenCalledWith('task_1');
    expect(attemptSignal?.aborted).toBe(true);
    const store = useRunStore.getState();
    expect(store.runs.task_1).toMatchObject({
      status: 'cancelled',
      error: null,
      errorCode: null,
      terminalSeen: true,
    });
    expect(store.connections.task_1).toMatchObject({ status: 'closed', error: null, attempt: 0 });
    expect(store.activeByConversation.conv_1).toBeNull();
    expect(eventNames(harness.vitals)).toEqual(['task_submit', 'run_started', 'run_terminal']);
    expect(harness.vitals.getEvents()[2]).toMatchObject({ name: 'run_terminal', outcome: 'cancelled' });
    expect(loadRunState('task_1')).toMatchObject({ status: 'cancelled', terminalSeen: true });

    await flushAsync();
    const callsAfterStop = harness.stopTask.mock.calls.length;
    await harness.controller.stopRun('task_1');
    expect(harness.stopTask).toHaveBeenCalledTimes(callsAfterStop);
  });

  it('surfaces stop failures on the connection and leaves the run running', async () => {
    const harness = createHarness();
    harness.stopTask.mockRejectedValueOnce(
      new ApiError('Stop failed', { code: 'HTTP', status: 500, retryable: true }),
    );
    harness.controller.submit({ conversationId: 'conv_1', prompt: 'Make a box', scenario: null });
    await flushAsync();
    const call = harness.stream.calls[0];
    call?.options.onOpen?.();
    await harness.controller.stopRun('task_1');
    const store = useRunStore.getState();
    expect(store.runs.task_1?.status).toBe('running');
    expect(store.connections.task_1?.error).toBe('Stop failed');
    expect(call?.options.signal?.aborted).toBe(false);
    expect(eventNames(harness.vitals)).not.toContain('run_terminal');
  });

  it('uses a fallback stop message for non-ApiError failures', async () => {
    const harness = createHarness();
    harness.stopTask.mockRejectedValueOnce(new Error('socket reset'));
    harness.controller.submit({ conversationId: 'conv_1', prompt: 'Make a box', scenario: null });
    await flushAsync();
    harness.stream.calls[0]?.options.onOpen?.();
    await harness.controller.stopRun('task_1');
    expect(useRunStore.getState().connections.task_1?.error).toBe('Could not stop the run. Try again.');
    expect(useRunStore.getState().runs.task_1?.status).toBe('running');
  });

  it('ignores stopRun for an unknown run id', async () => {
    const harness = createHarness();
    await harness.controller.stopRun('missing');
    expect(harness.stopTask).not.toHaveBeenCalled();
  });

  it('retries a failed run with the stored prompt and scenario', async () => {
    const harness = createHarness();
    harness.createTask.mockRejectedValueOnce(
      new ApiError('Service unavailable', { code: 'HTTP', status: 503, retryable: true }),
    );
    const firstId = harness.controller.submit({
      conversationId: 'conv_1',
      prompt: 'Retry me',
      scenario: 'drop',
    });
    await flushAsync();
    expect(useRunStore.getState().runs[firstId]?.status).toBe('failed');

    harness.createTask.mockResolvedValueOnce({ task_id: 'task_2' });
    const secondId = harness.controller.retryRun(firstId);
    expect(secondId).not.toBeNull();
    expect(secondId).not.toBe(firstId);
    await flushAsync();
    const createCall = harness.createTask.mock.calls.at(-1);
    expect(createCall?.[0]).toEqual({ conversation_id: 'conv_1', scenario: 'drop' });
    expect(createCall?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(harness.stream.calls[0]?.taskId).toBe('task_2');

    expect(harness.controller.retryRun('missing')).toBeNull();
    const base = useRunStore.getState().runs.task_2;
    expect(base).toBeDefined();
    if (base) {
      useRunStore.getState().replaceRun({ ...base, runId: 'empty_prompt', prompt: '' });
      expect(harness.controller.retryRun('empty_prompt')).toBeNull();
    }
  });
});

describe('RunController resume and reconnect', () => {
  it('resumes a persisted running task from its watermark and keeps streamed items', async () => {
    seedRunningRun();
    const harness = createHarness();

    const resumePromise = harness.controller.resumeConversation('conv_1');
    const duplicateResume = harness.controller.resumeRun('task_1');
    await duplicateResume;
    await flushAsync();
    expect(harness.stream.calls).toHaveLength(1);
    const call = harness.stream.calls[0];
    expect(call?.taskId).toBe('task_1');
    expect(call?.options.lastEventId).toBe(2);
    expect(useRunStore.getState().runs.task_1?.items[1]).toMatchObject({ text: 'partial', streaming: true });

    call?.options.onOpen?.();
    expect(useRunStore.getState().connections.task_1).toMatchObject({
      status: 'open',
      resynced: true,
      attempt: 0,
      error: null,
    });
    expect(harness.vitals.getEvents()).toHaveLength(1);
    expect(harness.vitals.getEvents()[0]).toMatchObject({
      name: 'run_resume_synced',
      run_id: 'task_1',
      source: 'resume',
      last_event_id: 2,
      reconnects: 0,
    });

    call?.options.onFrame({ id: 3, event: { type: 'task_ended' } });
    await resumePromise;
    const finishStore = useRunStore.getState();
    expect(finishStore.runs.task_1).toMatchObject({
      status: 'success',
      lastEventId: 3,
      terminalSeen: true,
    });
    expect(finishStore.runs.task_1?.items[0]).toEqual({ id: 'user:1', type: 'user', text: 'Make a box' });
    expect(finishStore.runs.task_1?.items[1]).toMatchObject({ text: 'partial', streaming: false });
    expect(finishStore.activeByConversation.conv_1).toBeNull();
    expect(eventNames(harness.vitals)).toEqual(['run_resume_synced', 'run_terminal']);
    expect(harness.vitals.getEvents()[1]).toMatchObject({ name: 'run_terminal', outcome: 'success' });
  });

  it('fails a resumed run as interrupted (task_lost) when the server responds 404', async () => {
    seedRunningRun({ lastEventId: 4 });
    const harness = createHarness();
    const resumePromise = harness.controller.resumeConversation('conv_1');
    await flushAsync();
    const call = harness.stream.calls[0];
    expect(call?.options.lastEventId).toBe(4);
    call?.reject(new ApiError('Task not found', { code: 'HTTP', status: 404, retryable: false }));
    await resumePromise;
    await flushAsync();

    const store = useRunStore.getState();
    const run = store.runs.task_1;
    expect(run).toMatchObject({
      status: 'failed',
      error: INTERRUPTED_MESSAGE,
      errorCode: 'task_lost',
      terminalSeen: true,
    });
    expect(run?.items).toHaveLength(2);
    expect(run?.items[0]).toEqual({ id: 'user:1', type: 'user', text: 'Make a box' });
    expect(run?.items[1]).toMatchObject({ type: 'assistant', text: 'partial', streaming: false });
    expect(store.activeByConversation.conv_1).toBeNull();
    expect(store.connections.task_1).toMatchObject({ status: 'closed', attempt: 0, error: null });
    expect(harness.stream.calls).toHaveLength(1);
    expect(eventNames(harness.vitals)).toEqual(['run_terminal']);
    expect(harness.vitals.getEvents()[0]).toMatchObject({
      name: 'run_terminal',
      run_id: 'task_1',
      outcome: 'failed',
      error_code: 'task_lost',
    });
    expect(harness.vitals.getEvents()[0]).not.toHaveProperty('duration_ms');
    expect(loadRunState('task_1')).toMatchObject({
      status: 'failed',
      errorCode: 'task_lost',
      error: INTERRUPTED_MESSAGE,
    });
  });

  it('does not resume missing, pending or terminal runs', async () => {
    const harness = createHarness();
    await harness.controller.resumeConversation('empty_conv');
    await harness.controller.resumeRun('missing');
    expect(harness.stream.calls).toHaveLength(0);

    const pendingId = useRunStore.getState().startPendingRun({
      conversationId: 'conv_1',
      submitId: 'sub_pending',
      prompt: 'pending',
      scenario: null,
      createdAt: 100,
    }).runId;
    await harness.controller.resumeRun(pendingId);
    expect(harness.stream.calls).toHaveLength(0);

    useRunStore.getState().replaceRun(
      seedRunningRun({ runId: 'task_done', status: 'success', terminalSeen: true }),
    );
    await harness.controller.resumeRun('task_done');
    expect(harness.stream.calls).toHaveLength(0);
  });

  it('drops the failed stream, backs off exponentially and reconnects with the applied watermark', async () => {
    const harness = createHarness({ backoffBaseMs: 100, backoffMaxMs: 150, stallMs: 8000 });
    harness.controller.submit({ conversationId: 'conv_1', prompt: 'Make a box', scenario: 'drop' });
    await flushAsync();
    const first = harness.stream.calls[0];
    first?.options.onOpen?.();
    first?.options.onFrame(assistantFrame(1, 'm1', 'A'));
    expect(useRunStore.getState().runs.task_1?.lastEventId).toBe(1);

    first?.reject(new ApiError('Connection interrupted.', { code: 'NETWORK', retryable: true }));
    await flushAsync();
    expect(harness.stream.calls).toHaveLength(1);
    expect(eventNames(harness.vitals)).toEqual(['task_submit', 'run_started', 'stream_disconnect']);
    expect(harness.vitals.getEvents()[2]).toMatchObject({
      name: 'stream_disconnect',
      run_id: 'task_1',
      attempt: 0,
      reason: 'network',
    });
    expect(useRunStore.getState().connections.task_1).toMatchObject({
      status: 'reconnecting',
      attempt: 0,
      resynced: false,
      error: 'Connection interrupted.',
    });

    await vi.advanceTimersByTimeAsync(99);
    expect(harness.stream.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await flushAsync();
    expect(harness.stream.calls).toHaveLength(2);
    const second = harness.stream.calls[1];
    expect(second?.options.lastEventId).toBe(1);
    expect(second?.options.signal?.aborted).toBe(false);

    second?.options.onOpen?.();
    expect(useRunStore.getState().connections.task_1).toMatchObject({
      status: 'open',
      resynced: true,
      attempt: 0,
      stalledSince: null,
      error: null,
    });
    expect(eventNames(harness.vitals)).toEqual([
      'task_submit',
      'run_started',
      'stream_disconnect',
      'stream_reconnect',
      'run_resume_synced',
    ]);
    expect(harness.vitals.getEvents()[4]).toMatchObject({
      name: 'run_resume_synced',
      source: 'reconnect',
      last_event_id: 1,
      reconnects: 1,
    });

    // Second failure happens after a successful open, so the attempt counter
    // was reset: the disconnect reports attempt 0 and backs off from the base.
    second?.reject(new Error('socket hangup'));
    await flushAsync();
    expect(eventNames(harness.vitals).filter((name) => name === 'stream_disconnect')).toHaveLength(2);
    expect(harness.vitals.getEvents()[5]).toMatchObject({
      name: 'stream_disconnect',
      attempt: 0,
      reason: 'network',
    });
    expect(useRunStore.getState().connections.task_1).toMatchObject({
      status: 'reconnecting',
      attempt: 0,
      error: 'Connection interrupted.',
    });
    await vi.advanceTimersByTimeAsync(99);
    expect(harness.stream.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    await flushAsync();
    expect(harness.stream.calls).toHaveLength(3);
    expect(harness.stream.calls[2]?.options.lastEventId).toBe(1);

    harness.stream.calls[2]?.options.onOpen?.();
    expect(eventNames(harness.vitals)).toEqual([
      'task_submit',
      'run_started',
      'stream_disconnect',
      'stream_reconnect',
      'run_resume_synced',
      'stream_disconnect',
      'stream_reconnect',
      'run_resume_synced',
    ]);
    expect(harness.vitals.getEvents()[6]).toMatchObject({
      name: 'stream_reconnect',
      attempt: 2,
    });
    expect(harness.vitals.getEvents()[7]).toMatchObject({
      name: 'run_resume_synced',
      source: 'reconnect',
      last_event_id: 1,
      reconnects: 2,
    });
    harness.stream.calls[2]?.options.onFrame({ id: 2, event: { type: 'task_ended' } });
    await flushAsync();
    expect(useRunStore.getState().runs.task_1?.status).toBe('success');
    expect(useRunStore.getState().runs.task_1?.items[1]).toMatchObject({ text: 'A', streaming: false });
  });

  it('backs off exponentially and caps the delay across consecutive failures', async () => {
    const harness = createHarness({ backoffBaseMs: 100, backoffMaxMs: 150 });
    harness.controller.submit({ conversationId: 'conv_1', prompt: 'Make a box', scenario: null });
    await flushAsync();

    harness.stream.calls[0]?.reject(new Error('first drop'));
    await flushAsync();
    expect(harness.vitals.getEvents().at(-1)).toMatchObject({ name: 'stream_disconnect', attempt: 0 });
    await vi.advanceTimersByTimeAsync(99);
    expect(harness.stream.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await flushAsync();
    expect(harness.stream.calls).toHaveLength(2);

    harness.stream.calls[1]?.reject(new Error('second drop'));
    await flushAsync();
    expect(harness.vitals.getEvents().at(-1)).toMatchObject({ name: 'stream_disconnect', attempt: 1 });
    await vi.advanceTimersByTimeAsync(149);
    expect(harness.stream.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    await flushAsync();
    expect(harness.stream.calls).toHaveLength(3);

    harness.stream.calls[2]?.reject(new Error('third drop'));
    await flushAsync();
    expect(harness.vitals.getEvents().at(-1)).toMatchObject({ name: 'stream_disconnect', attempt: 2 });
    await vi.advanceTimersByTimeAsync(149);
    expect(harness.stream.calls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1);
    await flushAsync();
    expect(harness.stream.calls).toHaveLength(4);
    expect(harness.stream.calls[3]?.options.lastEventId).toBe(0);
  });

  it('treats a stream that ends without a terminal frame as a network disconnect', async () => {
    const harness = createHarness({ backoffBaseMs: 50, backoffMaxMs: 50 });
    harness.controller.submit({ conversationId: 'conv_1', prompt: 'Make a box', scenario: null });
    await flushAsync();
    const first = harness.stream.calls[0];
    first?.options.onOpen?.();
    first?.resolve();
    await flushAsync();
    expect(eventNames(harness.vitals)).toContain('stream_disconnect');
    expect(harness.vitals.getEvents()[2]).toMatchObject({ name: 'stream_disconnect', reason: 'network' });
    expect(useRunStore.getState().connections.task_1).toMatchObject({
      status: 'reconnecting',
      error: 'The stream ended before the run finished.',
    });
    await vi.advanceTimersByTimeAsync(50);
    await flushAsync();
    expect(harness.stream.calls).toHaveLength(2);
    expect(harness.stream.calls[1]?.options.lastEventId).toBe(0);
    harness.stream.calls[1]?.options.onOpen?.();
    harness.stream.calls[1]?.options.onFrame({ id: 1, event: { type: 'task_ended' } });
    await flushAsync();
    expect(useRunStore.getState().runs.task_1?.status).toBe('success');
  });

  it('detects stalls, records run_stalled and reconnects automatically', async () => {
    const harness = createHarness({ stallMs: 1000, backoffBaseMs: 100, backoffMaxMs: 500 });
    harness.controller.submit({ conversationId: 'conv_1', prompt: 'Make a box', scenario: 'slow_start' });
    await flushAsync();
    const first = harness.stream.calls[0];
    first?.options.onOpen?.();

    await vi.advanceTimersByTimeAsync(999);
    expect(eventNames(harness.vitals)).toEqual(['task_submit', 'run_started']);
    expect(useRunStore.getState().connections.task_1?.status).toBe('open');

    await vi.advanceTimersByTimeAsync(1);
    await flushAsync();
    expect(first?.options.signal?.aborted).toBe(true);
    expect(eventNames(harness.vitals)).toEqual([
      'task_submit',
      'run_started',
      'run_stalled',
      'stream_disconnect',
    ]);
    expect(harness.vitals.getEvents()[2]).toMatchObject({
      name: 'run_stalled',
      run_id: 'task_1',
      silence_ms: 1000,
      threshold_ms: 1000,
    });
    expect(harness.vitals.getEvents()[3]).toMatchObject({
      name: 'stream_disconnect',
      attempt: 0,
      reason: 'stalled',
    });
    expect(useRunStore.getState().connections.task_1).toMatchObject({
      status: 'reconnecting',
      attempt: 0,
    });
    expect(useRunStore.getState().runs.task_1?.status).toBe('running');

    await vi.advanceTimersByTimeAsync(100);
    await flushAsync();
    expect(harness.stream.calls).toHaveLength(2);
    const second = harness.stream.calls[1];
    expect(second?.options.lastEventId).toBe(0);
    second?.options.onOpen?.();
    expect(useRunStore.getState().connections.task_1).toMatchObject({
      status: 'open',
      resynced: true,
      attempt: 0,
      stalledSince: null,
      error: null,
    });
    expect(harness.vitals.getEvents().map((event) => event.name)).toEqual([
      'task_submit',
      'run_started',
      'run_stalled',
      'stream_disconnect',
      'stream_reconnect',
      'run_resume_synced',
    ]);
    expect(harness.vitals.getEvents()[5]).toMatchObject({ source: 'reconnect', reconnects: 1 });

    second?.options.onFrame({ id: 1, event: { type: 'task_ended' } });
    await flushAsync();
    expect(useRunStore.getState().runs.task_1?.status).toBe('success');
  });

  it('reconnectNow drops the current chain and re-attaches immediately without backoff', async () => {
    const harness = createHarness({ backoffBaseMs: 5000, backoffMaxMs: 5000 });
    harness.controller.submit({ conversationId: 'conv_1', prompt: 'Make a box', scenario: null });
    await flushAsync();
    const first = harness.stream.calls[0];
    first?.options.onOpen?.();
    first?.options.onFrame(assistantFrame(1, 'm1', 'A'));

    harness.controller.reconnectNow('task_1');
    await flushAsync();
    expect(first?.options.signal?.aborted).toBe(true);
    expect(harness.stream.calls).toHaveLength(2);
    const second = harness.stream.calls[1];
    expect(second?.options.lastEventId).toBe(1);
    expect(eventNames(harness.vitals)).toEqual(['task_submit', 'run_started']);
    second?.options.onOpen?.();
    expect(eventNames(harness.vitals)).toEqual([
      'task_submit',
      'run_started',
      'run_resume_synced',
    ]);
    expect(harness.vitals.getEvents()[2]).toMatchObject({
      name: 'run_resume_synced',
      source: 'resume',
      last_event_id: 1,
      reconnects: 0,
    });
    expect(useRunStore.getState().connections.task_1).toMatchObject({
      status: 'open',
      resynced: true,
      attempt: 0,
    });

    second?.options.onFrame(assistantFrame(2, 'm2', 'B'));
    second?.options.onFrame({ id: 3, event: { type: 'task_ended' } });
    await flushAsync();
    const store = useRunStore.getState();
    expect(store.runs.task_1?.status).toBe('success');
    expect(store.runs.task_1?.lastEventId).toBe(3);
    expect(store.runs.task_1?.items.map((item) => item.type)).toEqual(['user', 'assistant', 'assistant']);

    harness.controller.reconnectNow('task_1');
    expect(harness.stream.calls).toHaveLength(2);
  });
});

describe('RunController burst coalescing and persistence debounce', () => {
  it('coalesces streaming publishes into one store update and persists on the debounce window', async () => {
    const harness = createHarness({ publishFrameMs: 16, persistDebounceMs: 400 });
    harness.controller.submit({ conversationId: 'conv_1', prompt: 'Burst', scenario: 'burst' });
    await flushAsync();
    const call = harness.stream.calls[0];
    call?.options.onOpen?.();
    expect(loadRunState('task_1')?.lastEventId).toBe(0);

    const updates: RunState[] = [];
    const unsubscribe = useRunStore.subscribe((state, previous) => {
      const next = state.runs.task_1;
      const before = previous.runs.task_1;
      if (next && next !== before) updates.push(next);
    });
    try {
      const letters = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
      letters.forEach((letter, index) => {
        call?.options.onFrame(deltaFrame(index + 1, letter));
      });

      expect(updates).toHaveLength(0);
      expect(useRunStore.getState().runs.task_1?.items[1]).toBeUndefined();
      expect(loadRunState('task_1')?.lastEventId).toBe(0);

      await vi.advanceTimersByTimeAsync(16);
      expect(updates).toHaveLength(1);
      expect(updates[0]?.lastEventId).toBe(10);
      expect(updates[0]?.items[1]).toMatchObject({
        type: 'assistant',
        text: 'abcdefghij',
        streaming: true,
      });
      expect(loadRunState('task_1')?.lastEventId).toBe(0);

      await vi.advanceTimersByTimeAsync(384);
      expect(updates).toHaveLength(1);
      const persisted = loadRunState('task_1');
      expect(persisted?.lastEventId).toBe(10);
      expect(persisted?.status).toBe('running');
      expect(persisted?.items[1]).toMatchObject({ type: 'assistant', text: 'abcdefghij', streaming: true });

      call?.options.onFrame({ id: 11, event: { type: 'task_ended' } });
      const finalRun = useRunStore.getState().runs.task_1;
      expect(finalRun?.status).toBe('success');
      expect(finalRun?.lastEventId).toBe(11);
      expect(finalRun?.items[1]).toMatchObject({ text: 'abcdefghij', streaming: false });
      await flushAsync();
      expect(loadRunState('task_1')).toMatchObject({
        status: 'success',
        terminalSeen: true,
        lastEventId: 11,
      });
      expect(updates.at(-1)?.status).toBe('success');
      expect(eventNames(harness.vitals)).toEqual([
        'task_submit',
        'run_started',
        'run_terminal',
      ]);
    } finally {
      unsubscribe();
    }
  });

  it('publishes terminal frames immediately even inside the coalescing window', async () => {
    const harness = createHarness({ publishFrameMs: 1000, persistDebounceMs: 1000 });
    harness.controller.submit({ conversationId: 'conv_1', prompt: 'Fast', scenario: 'happy' });
    await flushAsync();
    const call = harness.stream.calls[0];
    call?.options.onOpen?.();
    call?.options.onFrame(deltaFrame(1, 'x'));
    // Not yet published because the coalescing window has not elapsed.
    expect(useRunStore.getState().runs.task_1?.items[1]).toBeUndefined();

    call?.options.onFrame({ id: 2, event: { type: 'task_ended' } });
    const run = useRunStore.getState().runs.task_1;
    expect(run?.status).toBe('success');
    expect(run?.items[1]).toMatchObject({ text: 'x', streaming: false });
    await flushAsync();
    expect(loadRunState('task_1')).toMatchObject({ status: 'success', lastEventId: 2 });

    // No duplicate trailing publish after the coalescing timer would have fired.
    const updatesAfterTerminal = useRunStore.getState();
    await vi.advanceTimersByTimeAsync(2000);
    expect(useRunStore.getState().runs.task_1).toEqual(updatesAfterTerminal.runs.task_1);
  });
});

describe('RunController param edge cases', () => {
  it('accepts submit params with optional scenario and returns unique submit ids', () => {
    const harness = createHarness();
    const params: SubmitParams = { conversationId: 'conv_1', prompt: 'A', scenario: null };
    const first = harness.controller.submit(params);
    const second = harness.controller.submit(params);
    expect(first).not.toBe(second);
    expect(second).toMatch(/^sub_/);
  });
});
