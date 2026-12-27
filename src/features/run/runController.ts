import { ApiError, api } from '../../api/client';
import type { CreateTaskRequest, CreateTaskResponse, TaskScenario } from '../../api/types';
import { newId } from '../../lib/ids';
import { agentVitals } from '../../metrics';
import type { AgentVitals } from '../../metrics/agentVitals';
import { saveRunState } from './runPersistence';
import { INTERRUPTED_MESSAGE, useRunStore } from './runStore';
import { streamTaskEvents, type StreamTaskOptions } from './streamClient';
import { applyStreamFrame, finalizeRun, type RunState, type RunStatus } from './streamReducer';
import type { StreamFrame } from './frameCodec';

type StreamFn = (taskId: string, options: StreamTaskOptions) => Promise<void>;
type CreateTaskFn = (body: CreateTaskRequest, options?: { signal?: AbortSignal }) => Promise<CreateTaskResponse>;
type StopTaskFn = (taskId: string, options?: { signal?: AbortSignal }) => Promise<void>;

export interface RunControllerDeps {
  vitals?: AgentVitals;
  streamFn?: StreamFn;
  createTask?: CreateTaskFn;
  stopTask?: StopTaskFn;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  stallMs?: number;
  /** Coalescing window for store publishes during streaming (0 = synchronous). */
  publishFrameMs?: number;
  /** Debounce window for localStorage writes during streaming (0 = synchronous). */
  persistDebounceMs?: number;
}

export interface SubmitParams {
  conversationId: string;
  prompt: string;
  scenario: TaskScenario | null;
}

interface TerminalOverride {
  status: Exclude<RunStatus, 'running'>;
  error: string | null;
  errorCode: string | null;
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Orchestrates the client side of a task run against the official contract:
 *  - optimistic echo → POST api/tasks → attach SSE stream
 *  - SSE resume with last_event_id = highest contiguous applied id, exponential
 *    backoff, stall detection (run_stalled) and reconnect metrics
 *  - reload / second-tab resume: if the server no longer knows the task (404)
 *    the run fails as "interrupted" while streamed items stay visible
 *  - Stop: POST api/tasks/:id/stop, then mark the run cancelled locally because
 *    the server closes the stream without a terminal event
 *  - streamed frames are coalesced (~1 frame) before publishing to React and
 *    persisted on a debounce so a 2,000-delta burst never thrashes localStorage
 */
export class RunController {
  private readonly vitals: AgentVitals;
  private readonly streamFn: StreamFn;
  private readonly createTask: CreateTaskFn;
  private readonly stopTask: StopTaskFn;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;
  private readonly stallMs: number;
  private readonly publishFrameMs: number;
  private readonly persistDebounceMs: number;
  private readonly tasks = new Map<string, { abort: AbortController }>();
  private readonly stateByRun = new Map<string, RunState>();
  private readonly publishTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly lastPublishAt = new Map<string, number>();
  private readonly persistTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly terminalHandled = new Set<string>();
  private onRunChange: (() => void) | null = null;

  /** Registers a lightweight hook fired when a run starts or reaches a terminal state. */
  setOnRunChange(callback: (() => void) | null): void {
    this.onRunChange = callback;
  }

  constructor(deps: RunControllerDeps = {}) {
    this.vitals = deps.vitals ?? agentVitals;
    this.streamFn = deps.streamFn ?? streamTaskEvents;
    this.createTask = deps.createTask ?? ((body, options) => api.createTask(body, options));
    this.stopTask = deps.stopTask ?? ((taskId, options) => api.stopTask(taskId, options));
    this.backoffBaseMs = deps.backoffBaseMs ?? 400;
    this.backoffMaxMs = deps.backoffMaxMs ?? 4000;
    const envStall = Number(import.meta.env.VITE_STALL_MS ?? '');
    this.stallMs = deps.stallMs ?? (Number.isFinite(envStall) && envStall > 0 ? envStall : 8000);
    this.publishFrameMs = deps.publishFrameMs ?? 16;
    this.persistDebounceMs = deps.persistDebounceMs ?? 400;
  }

  private currentState(runId: string): RunState | undefined {
    return this.stateByRun.get(runId) ?? useRunStore.getState().runs[runId];
  }

  /* --- publishing (coalesced store updates) + persistence (debounced) ----- */

  private publish(runId: string, state: RunState, immediate = false): void {
    if (this.publishFrameMs <= 0 || immediate) {
      this.cancelPublishTimer(runId);
      useRunStore.getState().replaceRun(state);
      this.lastPublishAt.set(runId, Date.now());
      return;
    }
    if (this.publishTimers.has(runId)) return; // the trailing flush publishes the latest state
    const elapsed = Date.now() - (this.lastPublishAt.get(runId) ?? 0);
    if (elapsed >= this.publishFrameMs) {
      useRunStore.getState().replaceRun(state);
      this.lastPublishAt.set(runId, Date.now());
      return;
    }
    const timer = setTimeout(() => {
      this.publishTimers.delete(runId);
      this.flushPublish(runId);
    }, this.publishFrameMs - elapsed);
    this.publishTimers.set(runId, timer);
  }

  private flushPublish(runId: string): void {
    this.cancelPublishTimer(runId);
    const state = this.stateByRun.get(runId);
    if (!state) return;
    useRunStore.getState().replaceRun(state);
    this.lastPublishAt.set(runId, Date.now());
  }

  private cancelPublishTimer(runId: string): void {
    const timer = this.publishTimers.get(runId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.publishTimers.delete(runId);
    }
  }

  private schedulePersist(runId: string): void {
    if (this.persistDebounceMs <= 0) {
      this.persistNow(runId);
      return;
    }
    if (this.persistTimers.has(runId)) return;
    const timer = setTimeout(() => {
      this.persistTimers.delete(runId);
      this.persistNow(runId);
    }, this.persistDebounceMs);
    this.persistTimers.set(runId, timer);
  }

  private persistNow(runId: string): void {
    this.cancelPersistTimer(runId);
    const state = this.currentState(runId);
    if (state && !state.pending) saveRunState(state);
  }

  private cancelPersistTimer(runId: string): void {
    const timer = this.persistTimers.get(runId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.persistTimers.delete(runId);
    }
  }

  private abortChain(runId: string): void {
    const task = this.tasks.get(runId);
    if (!task) return;
    this.tasks.delete(runId);
    task.abort.abort();
  }

  /* --- submit → ack → stream ----------------------------------------------- */

  /**
   * Starts a run. The synchronous part records task_submit and paints the
   * optimistic echo before any await; returns the client submit id.
   */
  submit(params: SubmitParams): string {
    const submitId = newId('sub');
    this.vitals.taskSubmit({
      submitId,
      conversationId: params.conversationId,
      ...(params.scenario !== null ? { scenario: params.scenario } : {}),
    });
    const pending = useRunStore.getState().startPendingRun({
      conversationId: params.conversationId,
      submitId,
      prompt: params.prompt,
      scenario: params.scenario,
      createdAt: Date.now(),
    });
    this.stateByRun.set(submitId, pending);
    this.lastPublishAt.set(submitId, Date.now());
    void this.startTask(params, submitId);
    return submitId;
  }

  private async startTask(params: SubmitParams, submitId: string): Promise<void> {
    const abort = new AbortController();
    this.tasks.set(submitId, { abort });
    try {
      const body: CreateTaskRequest = {
        conversation_id: params.conversationId,
        ...(params.scenario !== null ? { scenario: params.scenario } : {}),
      };
      const ack = await this.createTask(body, { signal: abort.signal });
      if (abort.signal.aborted) {
        this.tasks.delete(submitId);
        this.stateByRun.delete(submitId);
        void this.stopTask(ack.task_id).catch(() => undefined);
        useRunStore.getState().finishRun(submitId, 'cancelled', null);
        return;
      }
      this.vitals.runStarted({
        submitId,
        runId: ack.task_id,
        conversationId: params.conversationId,
        ...(params.scenario !== null ? { scenario: params.scenario } : {}),
      });
      const committed = useRunStore.getState().commitTaskAck(submitId, ack.task_id);
      this.tasks.delete(submitId);
      this.stateByRun.delete(submitId);
      if (!committed) return;
      this.stateByRun.set(ack.task_id, committed);
      this.lastPublishAt.set(ack.task_id, Date.now());
      this.onRunChange?.();
      this.schedulePersist(ack.task_id);
      await this.attachStream(ack.task_id);
    } catch (error) {
      this.tasks.delete(submitId);
      if (abort.signal.aborted) {
        this.stateByRun.delete(submitId);
        useRunStore.getState().finishRun(submitId, 'cancelled', null);
        return;
      }
      this.stateByRun.delete(submitId);
      const message = error instanceof ApiError ? error.message : 'Could not start the run.';
      useRunStore.getState().failPendingRun(submitId, message);
    }
  }

  /** Hydrates persisted runs for a conversation and re-attaches to an active run. */
  async resumeConversation(conversationId: string): Promise<void> {
    const activeId = useRunStore.getState().hydrateConversation(conversationId);
    if (!activeId) return;
    await this.resumeRun(activeId);
  }

  /** Re-attaches the SSE stream of a persisted running task from its watermark. */
  async resumeRun(runId: string): Promise<void> {
    const run = this.currentState(runId);
    if (run?.status !== 'running' || run.pending) return;
    if (this.tasks.has(runId)) return;
    this.vitals.runResumeBegin(runId);
    useRunStore.getState().setConnection(runId, { status: 'connecting', attempt: 0, resynced: false, stalledSince: null, error: null });
    await this.attachStream(runId, { resumed: true });
  }

  /** Manual reconnect from the stalled banner: drops the current chain and resumes now. */
  reconnectNow(runId: string): void {
    const run = this.currentState(runId);
    if (run?.status !== 'running' || run.pending) return;
    this.abortChain(runId);
    this.vitals.runResumeBegin(runId);
    void this.attachStream(runId, { resumed: true });
  }

  /**
   * Stops a running (or still-pending) run. The mock closes the stream without
   * a terminal event after a stop, so cancellation is finalized locally.
   */
  async stopRun(runId: string): Promise<void> {
    const run = this.currentState(runId);
    if (run?.status !== 'running') return;

    if (run.pending) {
      this.abortChain(runId);
      this.stateByRun.delete(runId);
      useRunStore.getState().finishRun(runId, 'cancelled', null);
      return;
    }

    try {
      await this.stopTask(runId);
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Could not stop the run. Try again.';
      useRunStore.getState().setConnection(runId, { error: message });
      return;
    }
    const latest = this.currentState(runId);
    if (latest?.status !== 'running') return; // the stream already delivered a terminal frame
    const cancelled = finalizeRun(latest, 'cancelled', { error: null, errorCode: null });
    this.stateByRun.set(runId, cancelled);
    this.publish(runId, cancelled, true);
    this.onTerminal(runId, cancelled);
  }

  /** Re-submits the stored prompt of a failed or cancelled run. */
  retryRun(runId: string): string | null {
    const run = this.currentState(runId);
    if (!run || run.prompt.length === 0) return null;
    return this.submit({ conversationId: run.conversationId, prompt: run.prompt, scenario: run.scenario });
  }

  private onTerminal(runId: string, state: RunState | null, override?: TerminalOverride): void {
    if (this.terminalHandled.has(runId)) return;
    this.terminalHandled.add(runId);
    const status: Exclude<RunStatus, 'running'> =
      override?.status ?? (state && state.status !== 'running' ? state.status : 'failed');
    const error = override ? override.error : (state?.error ?? null);
    const errorCode = override ? override.errorCode : (state?.errorCode ?? null);

    this.vitals.runTerminal(runId, {
      outcome: status,
      artifactOpened: false,
      ...(errorCode !== null ? { error_code: errorCode } : {}),
    });

    this.cancelPersistTimer(runId);
    if (state) {
      const finished = finalizeRun(state, status, { error, errorCode });
      this.stateByRun.set(runId, finished);
      this.publish(runId, finished, true);
    }
    this.abortChain(runId);
    useRunStore.getState().finishRun(runId, status, error, errorCode);
    this.stateByRun.delete(runId);
    this.onRunChange?.();
  }

  private applyFrame(runId: string, frame: StreamFrame, onTerminalFrame: () => void): void {
    const current = this.currentState(runId);
    if (!current) return;
    const next = applyStreamFrame(current, frame, Date.now());
    if (next === current) return;
    this.stateByRun.set(runId, next);
    this.schedulePersist(runId);
    const terminal = next.terminalSeen;
    this.publish(runId, next, terminal);
    if (terminal) onTerminalFrame();
  }

  private async attachStream(runId: string, options: { resumed?: boolean } = {}): Promise<void> {
    const store = useRunStore;
    const vitals = this.vitals;
    const existing = this.tasks.get(runId);
    if (existing) existing.abort.abort();
    const chain = new AbortController();
    this.tasks.set(runId, { abort: chain });

    let reconnectAttempt = 0;
    let reconnects = 0;
    let hadDisconnect = false;
    let expectResumeBanner = options.resumed === true;
    let stalled = false;
    let finished = false;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    // These flags are mutated from stream and timer callbacks; read through closures.
    const isStalled = (): boolean => stalled;
    const isFinished = (): boolean => finished;
    const isAborted = (): boolean => chain.signal.aborted;

    const clearStall = (): void => {
      if (stallTimer !== null) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    };

    try {
      while (!chain.signal.aborted) {
        const attempt = new AbortController();
        const forwardAbort = (): void => {
          attempt.abort();
        };
        chain.signal.addEventListener('abort', forwardAbort, { once: true });
        stalled = false;
        finished = false;

        const armStall = (): void => {
          clearStall();
          stallTimer = setTimeout(() => {
            const current = this.currentState(runId);
            if (chain.signal.aborted || current?.status !== 'running') return;
            stalled = true;
            vitals.runStalled(runId, { silenceMs: this.stallMs, thresholdMs: this.stallMs });
            store.getState().setConnection(runId, {
              status: 'stalled',
              stalledSince: Date.now(),
              error: 'No updates received from the agent.',
            });
            attempt.abort();
          }, this.stallMs);
        };

        const connection = store.getState().connections[runId];
        const retrying = reconnectAttempt > 0 || hadDisconnect;
        store.getState().setConnection(runId, {
          status: retrying ? 'reconnecting' : 'connecting',
          attempt: reconnectAttempt,
          stalledSince: null,
          error: retrying ? (connection?.error ?? null) : null,
        });
        armStall();

        try {
          const cursor = this.currentState(runId)?.lastEventId ?? 0;
          await this.streamFn(runId, {
            lastEventId: cursor,
            signal: attempt.signal,
            onOpen: () => {
              armStall();
              if (hadDisconnect) {
                reconnects += 1;
                vitals.streamReconnect(runId, { attempt: reconnects });
              }
              const resumedNow = hadDisconnect || expectResumeBanner;
              if (resumedNow) {
                vitals.runResumeSynced(runId, {
                  source: hadDisconnect ? 'reconnect' : 'resume',
                  last_event_id: this.currentState(runId)?.lastEventId ?? 0,
                  reconnects,
                });
              }
              hadDisconnect = false;
              expectResumeBanner = false;
              reconnectAttempt = 0;
              store.getState().setConnection(runId, {
                status: 'open',
                attempt: 0,
                resynced: resumedNow,
                stalledSince: null,
                error: null,
              });
            },
            onFrame: (frame) => {
              armStall();
              this.applyFrame(runId, frame, () => {
                finished = true;
                clearStall();
                attempt.abort();
              });
            },
          });
          clearStall();
          const state = this.currentState(runId);
          if (isFinished() || state?.terminalSeen === true) {
            this.onTerminal(runId, state ?? null);
            return;
          }
          if (isAborted()) return;
          throw new ApiError('The stream ended before the run finished.', { code: 'NETWORK', retryable: true });
        } catch (error) {
          clearStall();
          const state = this.currentState(runId);
          if (state?.terminalSeen === true) {
            this.onTerminal(runId, state);
            return;
          }
          if (isAborted()) return;

          if (error instanceof ApiError && error.code === 'HTTP' && error.status === 404) {
            this.onTerminal(runId, state ?? null, {
              status: 'failed',
              error: INTERRUPTED_MESSAGE,
              errorCode: 'task_lost',
            });
            return;
          }

          const code = error instanceof ApiError ? error.code : 'NETWORK';
          const reason = isStalled() ? 'stalled' : code === 'ABORTED' ? 'aborted' : code === 'HTTP' ? 'server' : 'network';
          vitals.streamDisconnect(runId, { attempt: reconnectAttempt, reason });
          hadDisconnect = true;
          this.persistNow(runId);
          store.getState().setConnection(runId, {
            status: 'reconnecting',
            attempt: reconnectAttempt,
            resynced: false,
            error: error instanceof ApiError ? error.message : 'Connection interrupted.',
          });

          const delay = Math.min(this.backoffMaxMs, this.backoffBaseMs * 2 ** Math.min(reconnectAttempt, 5));
          reconnectAttempt += 1;
          await sleepAbortable(delay, chain.signal);
          if (isAborted()) return;
        } finally {
          chain.signal.removeEventListener('abort', forwardAbort);
        }
      }
    } finally {
      clearStall();
      if (this.tasks.get(runId)?.abort === chain) this.tasks.delete(runId);
    }
  }
}

export const runController = new RunController();
