/**
 * agentVitals — single owner of all agent-run timing (Part 1.1 review §4.1).
 *
 * Framework-agnostic: no React, no store imports. Uses performance.mark /
 * performance.measure for every duration (never Date.now() across awaits).
 * Paint-based events (optimistic echo, first visible progress) are measured with
 * double requestAnimationFrame so we time pixels, not React commits.
 *
 * Event names are fixed by the review's single source of truth:
 *   task_submit, task_echo_paint, task_first_progress_paint, run_started,
 *   stream_disconnect, stream_reconnect, run_resume_synced, run_terminal,
 *   run_stalled, web_vitals
 */

export type AgentVitalEventName =
  | 'task_submit'
  | 'task_echo_paint'
  | 'task_first_progress_paint'
  | 'run_started'
  | 'stream_disconnect'
  | 'stream_reconnect'
  | 'run_resume_synced'
  | 'run_terminal'
  | 'run_stalled'
  | 'web_vitals';

export type TerminalOutcome = 'success' | 'failed' | 'cancelled';

export interface AgentVitalEvent {
  name: AgentVitalEventName;
  /** Wall-clock timestamp (ms since epoch) for ordering only. Durations come from measures. */
  ts: number;
  /** Primary duration of the event in ms, from performance.measure where applicable. */
  duration_ms?: number;
  submit_id?: string;
  run_id?: string;
  [key: string]: unknown;
}

/** Event payload before the internal `ts` is stamped. */
interface AgentVitalInput {
  name: AgentVitalEventName;
  duration_ms?: number;
  submit_id?: string;
  run_id?: string;
  [key: string]: unknown;
}

export interface SubmitMeta {
  submitId: string;
  conversationId: string;
  scenario?: string;
  [key: string]: unknown;
}

export interface VitalsPerformance {
  now(): number;
  mark(name: string): void;
  measure(name: string, startMark: string, endMark: string): void;
}

export interface VitalsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AgentVitalsOptions {
  perf?: VitalsPerformance;
  storage?: VitalsStorage | null;
  /** Injected scheduler for double-rAF paint probes (tests). */
  requestFrame?: (cb: () => void) => void;
  /** Max events retained in the in-memory ring buffer. */
  bufferLimit?: number;
  /** Stall threshold is enforced by the run controller; recorded here for context. */
  timeOrigin?: number;
}

export interface VitalsSummary {
  ttfpMs: number | null;
  echoMs: number | null;
  inpMs: number | null;
  inpRating: string | null;
  lcpMs: number | null;
  cls: number | null;
  ttfbMs: number | null;
  runActive: boolean;
  activeRunIds: string[];
  runsStarted: number;
  disconnects: number;
  reconnects: number;
  stalls: number;
  resyncs: { run_id: string; duration_ms: number | null }[];
  terminals: Record<TerminalOutcome, number>;
  lastTerminal: { run_id: string; outcome: TerminalOutcome; artifact_opened: boolean } | null;
  runDurationsMs: number[];
}

const TERMINAL_STORE_KEY = 'energent-vitals:terminal-ids';
const FLUSH_STORE_KEY = 'energent-vitals:last-events';
const MAX_PERSISTED_IDS = 200;

function defaultPerf(): VitalsPerformance {
  if (typeof performance !== 'undefined') {
    return {
      now: () => performance.now(),
      mark: (name) => {
        try {
          performance.mark(name);
        } catch {
          /* mark is best-effort */
        }
      },
      measure: (name, startMark, endMark) => {
        performance.measure(name, startMark, endMark);
      },
    };
  }
  let now = 0;
  return {
    now: () => (now += 1),
    mark: () => undefined,
    measure: () => undefined,
  };
}

function defaultRequestFrame(cb: () => void): void {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        cb();
      });
    });
    return;
  }
  setTimeout(cb, 16);
}

function defaultStorage(): VitalsStorage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* storage may be blocked */
  }
  return null;
}

const markName = (kind: string, id: string): string => `av:${kind}:${id}`;

export class AgentVitals {
  private readonly perf: VitalsPerformance;
  private readonly storage: VitalsStorage | null;
  private readonly requestFrame: (cb: () => void) => void;
  private readonly bufferLimit: number;
  readonly timeOrigin: number;
  private readonly events: AgentVitalEvent[] = [];
  private readonly subscribers = new Set<() => void>();
  private readonly echoMeasured = new Set<string>();
  private readonly firstProgressMeasured = new Set<string>();
  private readonly startedRuns = new Set<string>();
  private readonly activeRuns = new Set<string>();
  private readonly terminalEmitted: Set<string>;
  private readonly disconnectMarks = new Map<string, string>();
  private readonly stallCounters = new Map<string, number>();
  private sink: ((events: AgentVitalEvent[]) => void) | null = null;
  private snapshotCache: VitalsSummary | null = null;
  private readonly onVisibilityChange: (() => void) | null = null;

  constructor(options: AgentVitalsOptions = {}) {
    this.perf = options.perf ?? defaultPerf();
    this.storage = options.storage === undefined ? defaultStorage() : options.storage;
    this.requestFrame = options.requestFrame ?? defaultRequestFrame;
    this.bufferLimit = options.bufferLimit ?? 500;
    this.timeOrigin = options.timeOrigin ?? (typeof performance !== 'undefined' ? performance.timeOrigin : 0);
    this.terminalEmitted = this.loadTerminalIds();

    if (options.perf === undefined && typeof document !== 'undefined') {
      this.onVisibilityChange = () => {
        if (document.visibilityState === 'hidden') this.flush();
      };
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  /* --- lifecycle ---------------------------------------------------------- */

  dispose(): void {
    if (this.onVisibilityChange && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    this.subscribers.clear();
  }

  setSink(sink: ((events: AgentVitalEvent[]) => void) | null): void {
    this.sink = sink;
  }

  /** Flushes buffered events to the sink (and a local snapshot) — call on hide/unload. */
  flush(): void {
    const pending = this.events.slice(-50);
    this.sink?.(pending);
    try {
      this.storage?.setItem(FLUSH_STORE_KEY, JSON.stringify(pending));
    } catch {
      /* storage quota / private mode — non-fatal */
    }
  }

  subscribe(listener: () => void): () => void {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  getEvents(): readonly AgentVitalEvent[] {
    return this.events;
  }

  getSummary(): VitalsSummary {
    this.snapshotCache ??= summarizeVitals(this.events, this.getActiveRunIds());
    return this.snapshotCache;
  }

  getActiveRunIds(): string[] {
    return [...this.activeRuns];
  }

  isRunActive(): boolean {
    return this.activeRuns.size > 0;
  }

  /* --- Metric 1: submission → optimistic echo → first visible progress ----- */

  /** Call at the very top of the submit handler, before any await. Returns the submit id. */
  taskSubmit(meta: SubmitMeta): string {
    const startMark = markName('task_submit', meta.submitId);
    this.perf.mark(startMark);
    this.emit({ name: 'task_submit', submit_id: meta.submitId, ...meta });
    return meta.submitId;
  }

  /**
   * Call from an effect after the optimistic user message + working indicator have
   * been committed. Measures the painted echo with a double rAF.
   */
  taskEchoPaint(submitId: string, extra: Record<string, unknown> = {}): void {
    if (this.echoMeasured.has(submitId)) return;
    this.echoMeasured.add(submitId);
    const startMark = markName('task_submit', submitId);
    this.requestFrame(() => {
      const endMark = markName('task_echo_paint', submitId);
      this.perf.mark(endMark);
      const duration = this.safeMeasure(`av:echo:${submitId}`, startMark, endMark);
      this.emit({
        name: 'task_echo_paint',
        submit_id: submitId,
        ...(duration === null ? {} : { duration_ms: round(duration) }),
        ...extra,
      });
    });
  }

  /** First streamed token / plan step / status chip painted (double rAF). Once per submit. */
  taskFirstProgressPaint(submitId: string, extra: Record<string, unknown> = {}): void {
    if (this.firstProgressMeasured.has(submitId)) return;
    this.firstProgressMeasured.add(submitId);
    const startMark = markName('task_submit', submitId);
    this.requestFrame(() => {
      const endMark = markName('task_first_progress_paint', submitId);
      this.perf.mark(endMark);
      const duration = this.safeMeasure(`av:ttfp:${submitId}`, startMark, endMark);
      this.emit({
        name: 'task_first_progress_paint',
        submit_id: submitId,
        ...(duration === null ? {} : { duration_ms: round(duration) }),
        ...extra,
      });
    });
  }

  /* --- Metric 2: run lifecycle & resume integrity -------------------------- */

  /** Server acknowledged the run with a run_id. Reconciles submit_id → run_id. */
  runStarted(meta: { submitId: string; runId: string; [key: string]: unknown }): void {
    if (this.startedRuns.has(meta.runId)) return;
    this.startedRuns.add(meta.runId);
    this.activeRuns.add(meta.runId);
    const { submitId, runId, ...rest } = meta;
    this.perf.mark(markName('run_started', runId));
    this.emit({ name: 'run_started', submit_id: submitId, run_id: runId, ...rest });
  }

  streamDisconnect(runId: string, meta: { attempt: number; reason?: string } = { attempt: 0 }): void {
    const mark = `av:stream_disconnect:${runId}:${String(meta.attempt)}:${String(this.perf.now())}`;
    this.perf.mark(mark);
    this.disconnectMarks.set(runId, mark);
    this.emit({
      name: 'stream_disconnect',
      run_id: runId,
      attempt: meta.attempt,
      ...(meta.reason === undefined ? {} : { reason: meta.reason }),
    });
  }

  streamReconnect(runId: string, meta: { attempt: number } = { attempt: 0 }): void {
    const endMark = markName(`stream_reconnect`, `${runId}:${String(meta.attempt)}:${String(this.perf.now())}`);
    this.perf.mark(endMark);
    const startMark = this.disconnectMarks.get(runId);
    let downMs: number | null = null;
    if (startMark) {
      downMs = this.safeMeasure(`av:reconnect:${runId}`, startMark, endMark);
      this.disconnectMarks.delete(runId);
    }
    this.emit({
      name: 'stream_reconnect',
      run_id: runId,
      attempt: meta.attempt,
      ...(downMs === null ? {} : { duration_ms: round(downMs) }),
    });
  }

  /** Marks the beginning of a resume reconcile (after reload / reconnect / second tab). */
  runResumeBegin(runId: string): void {
    this.perf.mark(markName('run_resume_begin', runId));
  }

  /** Snapshot reconciled with local state. Measures resync latency from runResumeBegin. */
  runResumeSynced(runId: string, extra: Record<string, unknown> = {}): void {
    const startMark = markName('run_resume_begin', runId);
    const endMark = markName('run_resume_synced', runId);
    this.perf.mark(endMark);
    const duration = this.safeMeasure(`av:resync:${runId}`, startMark, endMark);
    this.emit({
      name: 'run_resume_synced',
      run_id: runId,
      ...(duration === null ? {} : { duration_ms: round(duration) }),
      ...extra,
    });
  }

  /**
   * Terminal state reached. Exactly once per run_id across reloads (persisted
   * idempotency key). Returns false when suppressed as a duplicate.
   */
  runTerminal(
    runId: string,
    meta: { outcome: TerminalOutcome; artifactOpened?: boolean; [key: string]: unknown },
  ): boolean {
    if (this.terminalEmitted.has(runId)) {
      this.activeRuns.delete(runId);
      return false;
    }
    this.terminalEmitted.add(runId);
    this.persistTerminalIds();

    const { outcome, artifactOpened = false, ...rest } = meta;
    const endMark = markName('run_terminal', runId);
    this.perf.mark(endMark);
    const duration = this.safeMeasure(`av:run:${runId}`, markName('run_started', runId), endMark);
    this.activeRuns.delete(runId);
    this.emit({
      name: 'run_terminal',
      run_id: runId,
      outcome,
      artifact_opened: artifactOpened,
      ...(duration === null ? {} : { duration_ms: round(duration) }),
      ...rest,
    });
    return true;
  }

  runStalled(runId: string, meta: { silenceMs: number; thresholdMs?: number }): void {
    const count = (this.stallCounters.get(runId) ?? 0) + 1;
    this.stallCounters.set(runId, count);
    this.perf.mark(markName('run_stalled', `${runId}:${String(count)}`));
    this.emit({
      name: 'run_stalled',
      run_id: runId,
      silence_ms: Math.round(meta.silenceMs),
      ...(meta.thresholdMs === undefined ? {} : { threshold_ms: Math.round(meta.thresholdMs) }),
    });
  }

  /* --- Metric 3 + guardrails: web vitals ----------------------------------- */

  recordWebVital(meta: {
    metric: 'INP' | 'LCP' | 'CLS' | 'TTFB';
    value: number;
    rating?: string;
    attribution?: unknown;
    inRunWindow?: boolean;
  }): void {
    this.perf.mark(`av:web_vitals:${meta.metric}:${String(this.perf.now())}`);
    this.emit({
      name: 'web_vitals',
      metric: meta.metric,
      value: round(meta.value),
      ...(meta.rating === undefined ? {} : { rating: meta.rating }),
      run_active: this.isRunActive(),
      ...(meta.inRunWindow === undefined ? {} : { in_run_window: meta.inRunWindow }),
      ...(meta.attribution === undefined ? {} : { attribution: meta.attribution }),
    });
  }

  /* --- internals ----------------------------------------------------------- */

  private emit(event: AgentVitalInput): void {
    const full: AgentVitalEvent = {
      ...event,
      ts: Math.round(this.timeOrigin + this.perf.now()),
    };
    this.events.push(full);
    if (this.events.length > this.bufferLimit) {
      this.events.splice(0, this.events.length - this.bufferLimit);
    }
    this.snapshotCache = null;
    for (const listener of this.subscribers) {
      try {
        listener();
      } catch {
        /* a broken subscriber must never break timing */
      }
    }
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent<AgentVitalEvent>('agent-vitals', { detail: full }));
    }
  }

  private safeMeasure(name: string, startMark: string, endMark: string): number | null {
    try {
      this.perf.measure(name, startMark, endMark);
      if (typeof performance !== 'undefined' && typeof performance.getEntriesByName === 'function') {
        const entries = performance.getEntriesByName(name, 'measure');
        const last = entries[entries.length - 1];
        if (last) return last.duration;
        return null;
      }
      return null;
    } catch {
      return null;
    }
  }

  private loadTerminalIds(): Set<string> {
    try {
      const raw = this.storage?.getItem(TERMINAL_STORE_KEY);
      if (!raw) return new Set();
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return new Set(parsed.filter((value): value is string => typeof value === 'string'));
      }
    } catch {
      /* corrupted storage — start fresh */
    }
    return new Set();
  }

  private persistTerminalIds(): void {
    try {
      const ids = [...this.terminalEmitted].slice(-MAX_PERSISTED_IDS);
      this.storage?.setItem(TERMINAL_STORE_KEY, JSON.stringify(ids));
    } catch {
      /* non-fatal */
    }
  }
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Pure aggregator over the event stream — powers the dev HUD and tests. */
export function summarizeVitals(
  events: readonly AgentVitalEvent[],
  activeRunIds: readonly string[] = [],
): VitalsSummary {
  const summary: VitalsSummary = {
    ttfpMs: null,
    echoMs: null,
    inpMs: null,
    inpRating: null,
    lcpMs: null,
    cls: null,
    ttfbMs: null,
    runActive: activeRunIds.length > 0,
    activeRunIds: [...activeRunIds],
    runsStarted: 0,
    disconnects: 0,
    reconnects: 0,
    stalls: 0,
    resyncs: [],
    terminals: { success: 0, failed: 0, cancelled: 0 },
    lastTerminal: null,
    runDurationsMs: [],
  };

  for (const event of events) {
    switch (event.name) {
      case 'task_echo_paint':
        if (typeof event.duration_ms === 'number') summary.echoMs = event.duration_ms;
        break;
      case 'task_first_progress_paint':
        if (typeof event.duration_ms === 'number') summary.ttfpMs = event.duration_ms;
        break;
      case 'run_started':
        summary.runsStarted += 1;
        break;
      case 'stream_disconnect':
        summary.disconnects += 1;
        break;
      case 'stream_reconnect':
        summary.reconnects += 1;
        break;
      case 'run_resume_synced':
        summary.resyncs.push({
          run_id: typeof event.run_id === 'string' ? event.run_id : '',
          duration_ms: typeof event.duration_ms === 'number' ? event.duration_ms : null,
        });
        break;
      case 'run_stalled':
        summary.stalls += 1;
        break;
      case 'run_terminal': {
        const outcome = event.outcome;
        if (outcome === 'success' || outcome === 'failed' || outcome === 'cancelled') {
          summary.terminals[outcome] += 1;
          if (typeof event.duration_ms === 'number') summary.runDurationsMs.push(event.duration_ms);
          summary.lastTerminal = {
            run_id: typeof event.run_id === 'string' ? event.run_id : '',
            outcome,
            artifact_opened: event.artifact_opened === true,
          };
        }
        break;
      }
      case 'web_vitals': {
        const metric = event.metric;
        const value = typeof event.value === 'number' ? event.value : null;
        if (value === null) break;
        if (metric === 'INP') {
          summary.inpMs = value;
          summary.inpRating = typeof event.rating === 'string' ? event.rating : null;
        } else if (metric === 'LCP') {
          summary.lcpMs = value;
        } else if (metric === 'CLS') {
          summary.cls = value;
        } else if (metric === 'TTFB') {
          summary.ttfbMs = value;
        }
        break;
      }
      default:
        break;
    }
  }
  return summary;
}
