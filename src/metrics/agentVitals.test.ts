import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AgentVitals,
  summarizeVitals,
  type AgentVitalEvent,
  type AgentVitalEventName,
  type AgentVitalsOptions,
  type VitalsPerformance,
  type VitalsStorage,
} from './agentVitals';
import { initWebVitals } from './webVitals';

const webVitalsMocks = vi.hoisted(() => {
  interface Metric {
    name: string;
    value: number;
    rating: string;
    attribution?: unknown;
  }
  type Callback = (metric: Metric) => void;
  return {
    onINP: vi.fn<(callback: Callback, options?: { reportAllChanges?: boolean }) => void>(),
    onLCP: vi.fn<(callback: Callback) => void>(),
    onCLS: vi.fn<(callback: Callback) => void>(),
    onTTFB: vi.fn<(callback: Callback) => void>(),
  };
});

vi.mock('web-vitals/attribution', () => ({
  onINP: webVitalsMocks.onINP,
  onLCP: webVitalsMocks.onLCP,
  onCLS: webVitalsMocks.onCLS,
  onTTFB: webVitalsMocks.onTTFB,
}));

interface FakeWebVitalMetric {
  name: string;
  value: number;
  rating: string;
  attribution?: unknown;
}

class FakePerf implements VitalsPerformance {
  current = 0;
  readonly marks = new Map<string, number>();
  readonly durations = new Map<string, number>();
  readonly markCalls: string[] = [];
  readonly measureCalls: { name: string; startMark: string; endMark: string }[] = [];

  now(): number {
    return this.current;
  }

  mark(name: string): void {
    this.markCalls.push(name);
    this.marks.set(name, this.current);
  }

  measure(name: string, startMark: string, endMark: string): void {
    this.measureCalls.push({ name, startMark, endMark });
    const start = this.marks.get(startMark);
    const end = this.marks.get(endMark);
    if (start === undefined || end === undefined) {
      throw new Error(`Missing mark for ${name}`);
    }
    this.durations.set(name, end - start);
  }
}

class MemoryVitalsStorage implements VitalsStorage {
  readonly data = new Map<string, string>();
  failGet = false;
  failSet = false;

  getItem(key: string): string | null {
    if (this.failGet) throw new Error('get blocked');
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failSet) throw new Error('set blocked');
    this.data.set(key, value);
  }
}

const DOCUMENTED_EVENT_NAMES: AgentVitalEventName[] = [
  'task_submit',
  'task_echo_paint',
  'task_first_progress_paint',
  'run_started',
  'stream_disconnect',
  'stream_reconnect',
  'run_resume_synced',
  'run_stalled',
  'run_terminal',
  'web_vitals',
];

let perf: FakePerf;
let storage: MemoryVitalsStorage;
let frames: (() => void)[];

beforeEach(() => {
  perf = new FakePerf();
  storage = new MemoryVitalsStorage();
  frames = [];
  vi.stubGlobal('performance', {
    timeOrigin: 1000,
    now: () => perf.now(),
    mark: () => undefined,
    measure: () => undefined,
    getEntriesByName: (name: string): PerformanceEntry[] => {
      const duration = perf.durations.get(name);
      if (duration === undefined) return [];
      const entry: PerformanceEntry = {
        name,
        entryType: 'measure',
        startTime: 0,
        duration,
        toJSON: () => ({}),
      };
      return [entry];
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

function createVitals(options: Partial<AgentVitalsOptions> = {}): AgentVitals {
  return new AgentVitals({
    perf,
    storage,
    requestFrame: (cb) => frames.push(cb),
    timeOrigin: 1000,
    ...options,
  });
}

function flushFrames(): void {
  const pending = frames;
  frames = [];
  for (const cb of pending) cb();
}

function rawEvent(partial: Record<string, unknown>): AgentVitalEvent {
  return { name: 'task_submit', ts: 1, ...partial } as unknown as AgentVitalEvent;
}

function firstCallback(mock: { mock: { calls: unknown[][] } }): (metric: FakeWebVitalMetric) => void {
  const cb = mock.mock.calls[0]?.[0];
  if (typeof cb !== 'function') throw new Error('Callback was not registered');
  return cb as unknown as (metric: FakeWebVitalMetric) => void;
}

describe('AgentVitals event names and dispatch', () => {
  it('emits all ten documented event names in order and dispatches window CustomEvents', () => {
    const vitals = createVitals();
    const dispatched: AgentVitalEvent[] = [];
    const handler = (event: Event): void => {
      dispatched.push((event as CustomEvent<AgentVitalEvent>).detail);
    };
    window.addEventListener('agent-vitals', handler);
    try {
      perf.current = 1000;
      expect(vitals.taskSubmit({ submitId: 's1', conversationId: 'c1', scenario: 'happy' })).toBe('s1');

      perf.current = 1012.34;
      vitals.taskEchoPaint('s1');
      flushFrames();

      perf.current = 1040;
      vitals.taskFirstProgressPaint('s1');
      flushFrames();

      perf.current = 1100;
      vitals.runStarted({ submitId: 's1', runId: 'r1', conversationId: 'c1' });

      perf.current = 1130;
      vitals.streamDisconnect('r1', { attempt: 1, reason: 'drop' });

      perf.current = 1155;
      vitals.streamReconnect('r1', { attempt: 1 });

      perf.current = 1200;
      vitals.runResumeBegin('r1');

      perf.current = 1206;
      vitals.runResumeSynced('r1', { source: 'reload' });

      perf.current = 1210;
      vitals.runStalled('r1', { silenceMs: 12000.6, thresholdMs: 10000.4 });

      perf.current = 1260;
      vitals.runTerminal('r1', { outcome: 'success', artifactOpened: true });

      perf.current = 1300;
      vitals.recordWebVital({
        metric: 'INP',
        value: 123.456,
        rating: 'good',
        attribution: { target: 'btn' },
        inRunWindow: true,
      });

      const events = vitals.getEvents();
      expect(events.map((event) => event.name)).toEqual(DOCUMENTED_EVENT_NAMES);
      expect(dispatched).toHaveLength(DOCUMENTED_EVENT_NAMES.length);
      expect(dispatched).toEqual(events);
      expect(events.map((event) => event.ts)).toEqual([
        2000, 2012, 2040, 2100, 2130, 2155, 2206, 2210, 2260, 2300,
      ]);

      expect(events[0]).toEqual({
        name: 'task_submit',
        ts: 2000,
        submit_id: 's1',
        submitId: 's1',
        conversationId: 'c1',
        scenario: 'happy',
      });
      expect(events[1]).toEqual({
        name: 'task_echo_paint',
        ts: 2012,
        submit_id: 's1',
        duration_ms: 12.34,
      });
      expect(events[2]).toEqual({
        name: 'task_first_progress_paint',
        ts: 2040,
        submit_id: 's1',
        duration_ms: 40,
      });
      expect(events[3]).toEqual({
        name: 'run_started',
        ts: 2100,
        submit_id: 's1',
        run_id: 'r1',
        conversationId: 'c1',
      });
      expect(events[4]).toEqual({
        name: 'stream_disconnect',
        ts: 2130,
        run_id: 'r1',
        attempt: 1,
        reason: 'drop',
      });
      expect(events[5]).toEqual({
        name: 'stream_reconnect',
        ts: 2155,
        run_id: 'r1',
        attempt: 1,
        duration_ms: 25,
      });
      expect(events[6]).toEqual({
        name: 'run_resume_synced',
        ts: 2206,
        run_id: 'r1',
        duration_ms: 6,
        source: 'reload',
      });
      expect(events[7]).toEqual({
        name: 'run_stalled',
        ts: 2210,
        run_id: 'r1',
        silence_ms: 12001,
        threshold_ms: 10000,
      });
      expect(events[8]).toEqual({
        name: 'run_terminal',
        ts: 2260,
        run_id: 'r1',
        outcome: 'success',
        artifact_opened: true,
        duration_ms: 160,
      });
      expect(events[9]).toEqual({
        name: 'web_vitals',
        ts: 2300,
        metric: 'INP',
        value: 123.46,
        rating: 'good',
        run_active: false,
        in_run_window: true,
        attribution: { target: 'btn' },
      });
    } finally {
      window.removeEventListener('agent-vitals', handler);
    }
  });

  it('rounds ts from timeOrigin plus perf.now', () => {
    const vitals = createVitals({ timeOrigin: 5000 });
    perf.current = 12.6;
    vitals.taskSubmit({ submitId: 's1', conversationId: 'c1' });
    expect(vitals.getEvents()[0]?.ts).toBe(5013);
  });
});

describe('taskSubmit, taskEchoPaint and taskFirstProgressPaint', () => {
  it('marks the submit start and defers echo measurement to the injected frame callback', () => {
    const vitals = createVitals();
    perf.current = 200;
    vitals.taskSubmit({ submitId: 's1', conversationId: 'c1' });
    expect(perf.markCalls).toEqual(['av:task_submit:s1']);
    expect(vitals.getEvents()).toHaveLength(1);

    perf.current = 230.126;
    vitals.taskEchoPaint('s1');
    expect(vitals.getEvents()).toHaveLength(1);
    flushFrames();
    expect(perf.measureCalls).toEqual([
      { name: 'av:echo:s1', startMark: 'av:task_submit:s1', endMark: 'av:task_echo_paint:s1' },
    ]);
    expect(vitals.getEvents()[1]).toEqual({
      name: 'task_echo_paint',
      ts: 1230,
      submit_id: 's1',
      duration_ms: 30.13,
    });
  });

  it('measures echo and first progress only once per submit', () => {
    const vitals = createVitals();
    perf.current = 0;
    vitals.taskSubmit({ submitId: 's1', conversationId: 'c1' });
    vitals.taskEchoPaint('s1');
    vitals.taskEchoPaint('s1');
    vitals.taskFirstProgressPaint('s1');
    vitals.taskFirstProgressPaint('s1');
    perf.current = 25;
    flushFrames();
    vitals.taskEchoPaint('s1');
    vitals.taskFirstProgressPaint('s1');
    flushFrames();
    const names = vitals.getEvents().map((event) => event.name);
    expect(names).toEqual(['task_submit', 'task_echo_paint', 'task_first_progress_paint']);
    expect(frames).toHaveLength(0);
  });

  it('tracks echo and first progress independently and per submit id', () => {
    const vitals = createVitals();
    perf.current = 0;
    vitals.taskSubmit({ submitId: 's1', conversationId: 'c1' });
    vitals.taskSubmit({ submitId: 's2', conversationId: 'c1' });
    vitals.taskEchoPaint('s1');
    vitals.taskFirstProgressPaint('s2');
    perf.current = 10;
    flushFrames();
    const echo = vitals.getEvents().find((event) => event.name === 'task_echo_paint');
    const progress = vitals.getEvents().find((event) => event.name === 'task_first_progress_paint');
    expect(echo?.submit_id).toBe('s1');
    expect(echo?.duration_ms).toBe(10);
    expect(progress?.submit_id).toBe('s2');
    expect(progress?.duration_ms).toBe(10);
  });

  it('spreads extra fields into echo and first progress events', () => {
    const vitals = createVitals();
    vitals.taskSubmit({ submitId: 's1', conversationId: 'c1' });
    perf.current = 8;
    vitals.taskEchoPaint('s1', { run_id: 'r1', attempt: 1 });
    vitals.taskFirstProgressPaint('s1', { source: 'stream' });
    flushFrames();
    expect(vitals.getEvents()[1]).toMatchObject({ name: 'task_echo_paint', run_id: 'r1', attempt: 1, duration_ms: 8 });
    expect(vitals.getEvents()[2]).toMatchObject({
      name: 'task_first_progress_paint',
      source: 'stream',
      duration_ms: 8,
    });
  });

  it('omits duration_ms when the submit mark is missing', () => {
    const vitals = createVitals();
    vitals.taskEchoPaint('orphan');
    vitals.taskFirstProgressPaint('orphan');
    flushFrames();
    const [echo, progress] = vitals.getEvents();
    expect(echo).toMatchObject({ name: 'task_echo_paint', submit_id: 'orphan' });
    expect(echo).not.toHaveProperty('duration_ms');
    expect(progress).toMatchObject({ name: 'task_first_progress_paint', submit_id: 'orphan' });
    expect(progress).not.toHaveProperty('duration_ms');
  });

  it('omits duration_ms when performance.measure throws', () => {
    const throwingPerf: VitalsPerformance = {
      now: () => 0,
      mark: () => undefined,
      measure: () => {
        throw new Error('unsupported');
      },
    };
    const vitals = createVitals({ perf: throwingPerf });
    vitals.taskSubmit({ submitId: 's1', conversationId: 'c1' });
    vitals.taskEchoPaint('s1');
    vitals.taskFirstProgressPaint('s1');
    flushFrames();
    const events = vitals.getEvents();
    expect(events).toHaveLength(3);
    expect(events[1]).not.toHaveProperty('duration_ms');
    expect(events[2]).not.toHaveProperty('duration_ms');
  });
});

describe('run lifecycle events', () => {
  it('dedupes run_started per run id and tracks active run ids', () => {
    const vitals = createVitals();
    expect(vitals.isRunActive()).toBe(false);
    expect(vitals.getActiveRunIds()).toEqual([]);
    vitals.runStarted({ submitId: 's1', runId: 'r1', attempt: 1 });
    vitals.runStarted({ submitId: 's1', runId: 'r1', attempt: 2 });
    vitals.runStarted({ submitId: 's2', runId: 'r2' });
    expect(vitals.getEvents()).toHaveLength(2);
    expect(vitals.getEvents()[0]).toEqual({
      name: 'run_started',
      ts: 1000,
      submit_id: 's1',
      run_id: 'r1',
      attempt: 1,
    });
    expect(vitals.getEvents()[1]).toMatchObject({ name: 'run_started', submit_id: 's2', run_id: 'r2' });
    expect(vitals.getActiveRunIds()).toEqual(['r1', 'r2']);
    expect(vitals.isRunActive()).toBe(true);
    expect(perf.markCalls).toEqual(['av:run_started:r1', 'av:run_started:r2']);
  });

  it('emits run_terminal exactly once per run with duration from run_started', () => {
    const vitals = createVitals();
    perf.current = 100;
    vitals.runStarted({ submitId: 's1', runId: 'r1' });
    perf.current = 350;
    expect(vitals.runTerminal('r1', { outcome: 'failed', error_code: 'stream_error' })).toBe(true);
    expect(vitals.runTerminal('r1', { outcome: 'success' })).toBe(false);
    expect(vitals.isRunActive()).toBe(false);
    const events = vitals.getEvents();
    expect(events.map((event) => event.name)).toEqual(['run_started', 'run_terminal']);
    expect(events[1]).toEqual({
      name: 'run_terminal',
      ts: 1350,
      run_id: 'r1',
      outcome: 'failed',
      artifact_opened: false,
      duration_ms: 250,
      error_code: 'stream_error',
    });
    expect(storage.getItem('energent-vitals:terminal-ids')).toBe('["r1"]');
  });

  it('removes only the terminated run from active runs', () => {
    const vitals = createVitals();
    vitals.runStarted({ submitId: 's1', runId: 'r1' });
    vitals.runStarted({ submitId: 's2', runId: 'r2' });
    expect(vitals.runTerminal('r1', { outcome: 'cancelled' })).toBe(true);
    expect(vitals.getActiveRunIds()).toEqual(['r2']);
    expect(vitals.isRunActive()).toBe(true);
    expect(vitals.runTerminal('r2', { outcome: 'success' })).toBe(true);
    expect(vitals.isRunActive()).toBe(false);
  });

  it('suppresses persisted duplicate terminals across instances and clears activity', () => {
    const first = createVitals();
    first.runStarted({ submitId: 's1', runId: 'r1' });
    expect(first.runTerminal('r1', { outcome: 'success' })).toBe(true);

    const second = createVitals();
    second.runStarted({ submitId: 's1', runId: 'r1' });
    expect(second.isRunActive()).toBe(true);
    expect(second.runTerminal('r1', { outcome: 'success' })).toBe(false);
    expect(second.isRunActive()).toBe(false);
    expect(second.getEvents().map((event) => event.name)).toEqual(['run_started']);

    expect(second.runTerminal('r2', { outcome: 'success' })).toBe(true);
    expect(storage.getItem('energent-vitals:terminal-ids')).toBe('["r1","r2"]');
  });

  it('ignores corrupt persisted terminal ids and filters non-string entries', () => {
    storage.data.set('energent-vitals:terminal-ids', '{not json');
    expect(createVitals().runTerminal('r1', { outcome: 'success' })).toBe(true);

    storage.data.set('energent-vitals:terminal-ids', '{"a":1}');
    expect(createVitals().runTerminal('r2', { outcome: 'success' })).toBe(true);

    storage.data.set('energent-vitals:terminal-ids', '["r1", 5, null, {"x":1}, "r2"]');
    const vitals = createVitals();
    expect(vitals.runTerminal('r1', { outcome: 'success' })).toBe(false);
    expect(vitals.runTerminal('r2', { outcome: 'success' })).toBe(false);
    expect(vitals.runTerminal('r3', { outcome: 'success' })).toBe(true);
  });

  it('survives storage read and write failures', () => {
    storage.failGet = true;
    storage.failSet = true;
    const vitals = createVitals();
    expect(vitals.runTerminal('r1', { outcome: 'success' })).toBe(true);
    expect(vitals.getEvents()).toHaveLength(1);
  });

  it('caps persisted terminal ids at 200 entries keeping the most recent', () => {
    const vitals = createVitals();
    for (let i = 0; i < 205; i += 1) {
      vitals.runTerminal(`r${String(i)}`, { outcome: 'success' });
    }
    const persisted = JSON.parse(storage.getItem('energent-vitals:terminal-ids') ?? '[]') as string[];
    expect(persisted).toHaveLength(200);
    expect(persisted[0]).toBe('r5');
    expect(persisted[199]).toBe('r204');
  });

  it('omits duration_ms when the run was never started locally', () => {
    const vitals = createVitals();
    expect(vitals.runTerminal('orphan', { outcome: 'success' })).toBe(true);
    const event = vitals.getEvents()[0];
    expect(event).toMatchObject({ name: 'run_terminal', run_id: 'orphan', outcome: 'success' });
    expect(event).not.toHaveProperty('duration_ms');
  });

  it('uses browser localStorage by default for terminal dedupe', () => {
    localStorage.clear();
    const first = new AgentVitals({ perf, requestFrame: (cb) => frames.push(cb), timeOrigin: 1000 });
    expect(first.runTerminal('r-local', { outcome: 'success' })).toBe(true);
    expect(localStorage.getItem('energent-vitals:terminal-ids')).toContain('r-local');
    const second = new AgentVitals({ perf, requestFrame: (cb) => frames.push(cb), timeOrigin: 1000 });
    expect(second.runTerminal('r-local', { outcome: 'success' })).toBe(false);
  });
});

describe('stream disconnect and reconnect', () => {
  it('records disconnect metadata and measures reconnect downtime', () => {
    const vitals = createVitals();
    perf.current = 100;
    vitals.streamDisconnect('r1', { attempt: 1, reason: 'network' });
    perf.current = 260.555;
    vitals.streamReconnect('r1', { attempt: 1 });
    const [disconnect, reconnect] = vitals.getEvents();
    expect(disconnect).toEqual({
      name: 'stream_disconnect',
      ts: 1100,
      run_id: 'r1',
      attempt: 1,
      reason: 'network',
    });
    expect(reconnect).toEqual({
      name: 'stream_reconnect',
      ts: 1261,
      run_id: 'r1',
      attempt: 1,
      duration_ms: 160.56,
    });
    expect(perf.measureCalls).toEqual([
      {
        name: 'av:reconnect:r1',
        startMark: 'av:stream_disconnect:r1:1:100',
        endMark: 'av:stream_reconnect:r1:1:260.555',
      },
    ]);
  });

  it('omits reason when absent and duration_ms when there was no disconnect', () => {
    const vitals = createVitals();
    vitals.streamDisconnect('r1');
    vitals.streamReconnect('r2', { attempt: 2 });
    const [disconnect, reconnect] = vitals.getEvents();
    expect(disconnect).toMatchObject({ name: 'stream_disconnect', run_id: 'r1', attempt: 0 });
    expect(disconnect).not.toHaveProperty('reason');
    expect(reconnect).toMatchObject({ name: 'stream_reconnect', run_id: 'r2', attempt: 2 });
    expect(reconnect).not.toHaveProperty('duration_ms');
  });

  it('measures each disconnect/reconnect cycle per run and clears the mark after reconnect', () => {
    const vitals = createVitals();
    perf.current = 10;
    vitals.streamDisconnect('r1', { attempt: 1 });
    perf.current = 30;
    vitals.streamReconnect('r1', { attempt: 1 });
    perf.current = 50;
    vitals.streamDisconnect('r1', { attempt: 2 });
    perf.current = 75;
    vitals.streamReconnect('r1', { attempt: 2 });
    vitals.streamReconnect('r1', { attempt: 2 });
    const reconnects = vitals.getEvents().filter((event) => event.name === 'stream_reconnect');
    expect(reconnects.map((event) => event.duration_ms)).toEqual([20, 25, undefined]);
    expect(reconnects[2]).not.toHaveProperty('duration_ms');
  });

  it('measures two run ids independently', () => {
    const vitals = createVitals();
    perf.current = 100;
    vitals.streamDisconnect('r1', { attempt: 1 });
    perf.current = 120;
    vitals.streamDisconnect('r2', { attempt: 1 });
    perf.current = 150;
    vitals.streamReconnect('r2', { attempt: 1 });
    perf.current = 200;
    vitals.streamReconnect('r1', { attempt: 1 });
    const reconnects = vitals.getEvents().filter((event) => event.name === 'stream_reconnect');
    expect(reconnects[0]).toMatchObject({ run_id: 'r2', duration_ms: 30 });
    expect(reconnects[1]).toMatchObject({ run_id: 'r1', duration_ms: 100 });
  });
});

describe('resume sync and stall events', () => {
  it('measures resync latency from runResumeBegin and spreads extra fields', () => {
    const vitals = createVitals();
    perf.current = 50;
    vitals.runResumeBegin('r1');
    expect(vitals.getEvents()).toHaveLength(0);
    expect(perf.markCalls).toEqual(['av:run_resume_begin:r1']);
    perf.current = 87.129;
    vitals.runResumeSynced('r1', { source: 'reload', frames: 4 });
    expect(vitals.getEvents()[0]).toEqual({
      name: 'run_resume_synced',
      ts: 1087,
      run_id: 'r1',
      duration_ms: 37.13,
      source: 'reload',
      frames: 4,
    });
    expect(perf.measureCalls[0]).toEqual({
      name: 'av:resync:r1',
      startMark: 'av:run_resume_begin:r1',
      endMark: 'av:run_resume_synced:r1',
    });
  });

  it('omits duration_ms when runResumeSynced has no prior begin mark', () => {
    const vitals = createVitals();
    vitals.runResumeSynced('r1');
    const event = vitals.getEvents()[0];
    expect(event).toMatchObject({ name: 'run_resume_synced', run_id: 'r1' });
    expect(event).not.toHaveProperty('duration_ms');
  });

  it('rounds stall metadata and increments per-run marks', () => {
    const vitals = createVitals();
    vitals.runStalled('r1', { silenceMs: 12000.4, thresholdMs: 10000.5 });
    vitals.runStalled('r1', { silenceMs: 15000 });
    vitals.runStalled('r2', { silenceMs: 9000.5 });
    const events = vitals.getEvents();
    expect(events[0]).toEqual({
      name: 'run_stalled',
      ts: 1000,
      run_id: 'r1',
      silence_ms: 12000,
      threshold_ms: 10001,
    });
    expect(events[1]).toEqual({ name: 'run_stalled', ts: 1000, run_id: 'r1', silence_ms: 15000 });
    expect(events[1]).not.toHaveProperty('threshold_ms');
    expect(events[2]).toMatchObject({ run_id: 'r2', silence_ms: 9001 });
    expect(perf.markCalls).toEqual([
      'av:run_stalled:r1:1',
      'av:run_stalled:r1:2',
      'av:run_stalled:r2:1',
    ]);
  });
});

describe('recordWebVital', () => {
  it('records rounded values with optional fields omitted when absent', () => {
    const vitals = createVitals();
    vitals.recordWebVital({ metric: 'LCP', value: 2500.555 });
    const event = vitals.getEvents()[0];
    expect(event).toEqual({
      name: 'web_vitals',
      ts: 1000,
      metric: 'LCP',
      value: 2500.55,
      run_active: false,
    });
    expect(event).not.toHaveProperty('rating');
    expect(event).not.toHaveProperty('in_run_window');
    expect(event).not.toHaveProperty('attribution');
    expect(perf.markCalls).toEqual(['av:web_vitals:LCP:0']);
  });

  it('sets run_active while a run is active and includes rating, attribution and window flag', () => {
    const vitals = createVitals();
    vitals.runStarted({ submitId: 's1', runId: 'r1' });
    vitals.recordWebVital({
      metric: 'INP',
      value: 180.129,
      rating: 'good',
      attribution: { target: 'button', interactionType: 'pointer' },
      inRunWindow: true,
    });
    expect(vitals.getEvents()[1]).toEqual({
      name: 'web_vitals',
      ts: 1000,
      metric: 'INP',
      value: 180.13,
      rating: 'good',
      run_active: true,
      in_run_window: true,
      attribution: { target: 'button', interactionType: 'pointer' },
    });
  });
});

describe('summarizeVitals', () => {
  it('returns an empty default summary', () => {
    expect(summarizeVitals([])).toEqual({
      ttfpMs: null,
      echoMs: null,
      inpMs: null,
      inpRating: null,
      lcpMs: null,
      cls: null,
      ttfbMs: null,
      runActive: false,
      activeRunIds: [],
      runsStarted: 0,
      disconnects: 0,
      reconnects: 0,
      stalls: 0,
      resyncs: [],
      terminals: { success: 0, failed: 0, cancelled: 0 },
      lastTerminal: null,
      runDurationsMs: [],
    });
  });

  it('reports active run ids from the supplied list', () => {
    const summary = summarizeVitals([], ['r1', 'r2']);
    expect(summary.runActive).toBe(true);
    expect(summary.activeRunIds).toEqual(['r1', 'r2']);
  });

  it('keeps the latest echo and ttfp durations and ignores non-numeric ones', () => {
    const summary = summarizeVitals([
      rawEvent({ name: 'task_echo_paint', duration_ms: 10 }),
      rawEvent({ name: 'task_echo_paint', duration_ms: 25 }),
      rawEvent({ name: 'task_echo_paint', duration_ms: 'bad' }),
      rawEvent({ name: 'task_first_progress_paint', duration_ms: 120 }),
      rawEvent({ name: 'task_first_progress_paint', duration_ms: 90 }),
      rawEvent({ name: 'task_first_progress_paint', duration_ms: null }),
    ]);
    expect(summary.echoMs).toBe(25);
    expect(summary.ttfpMs).toBe(90);
  });

  it('counts lifecycle events and collects resync and terminal details', () => {
    const summary = summarizeVitals([
      rawEvent({ name: 'run_started' }),
      rawEvent({ name: 'run_started' }),
      rawEvent({ name: 'stream_disconnect' }),
      rawEvent({ name: 'stream_disconnect' }),
      rawEvent({ name: 'stream_disconnect' }),
      rawEvent({ name: 'stream_reconnect' }),
      rawEvent({ name: 'run_stalled' }),
      rawEvent({ name: 'run_stalled' }),
      rawEvent({ name: 'run_resume_synced', run_id: 'r1', duration_ms: 30 }),
      rawEvent({ name: 'run_resume_synced' }),
      rawEvent({ name: 'run_resume_synced', run_id: 'r2', duration_ms: 'bad' }),
      rawEvent({ name: 'run_terminal', run_id: 'r1', outcome: 'success', duration_ms: 500 }),
      rawEvent({ name: 'run_terminal', run_id: 'r2', outcome: 'failed', duration_ms: 250, artifact_opened: true }),
      rawEvent({ name: 'run_terminal', run_id: 'r3', outcome: 'cancelled' }),
      rawEvent({ name: 'run_terminal', run_id: 'r4', outcome: 'weird', duration_ms: 999 }),
      rawEvent({ name: 'run_terminal', run_id: 'r5', outcome: 'success', duration_ms: 'bad' }),
    ]);
    expect(summary.runsStarted).toBe(2);
    expect(summary.disconnects).toBe(3);
    expect(summary.reconnects).toBe(1);
    expect(summary.stalls).toBe(2);
    expect(summary.resyncs).toEqual([
      { run_id: 'r1', duration_ms: 30 },
      { run_id: '', duration_ms: null },
      { run_id: 'r2', duration_ms: null },
    ]);
    expect(summary.terminals).toEqual({ success: 2, failed: 1, cancelled: 1 });
    expect(summary.runDurationsMs).toEqual([500, 250]);
    expect(summary.lastTerminal).toEqual({ run_id: 'r5', outcome: 'success', artifact_opened: false });
  });

  it('tracks the last terminal with artifact_opened only when strictly true', () => {
    const summary = summarizeVitals([
      rawEvent({ name: 'run_terminal', run_id: 'r1', outcome: 'success', artifact_opened: true }),
      rawEvent({ name: 'run_terminal', outcome: 'failed', artifact_opened: 'yes' }),
    ]);
    expect(summary.lastTerminal).toEqual({ run_id: '', outcome: 'failed', artifact_opened: false });
    expect(summary.terminals).toEqual({ success: 1, failed: 1, cancelled: 0 });
  });

  it('aggregates web vitals metrics and ignores invalid values', () => {
    const summary = summarizeVitals([
      rawEvent({ name: 'web_vitals', metric: 'INP', value: 180, rating: 'good' }),
      rawEvent({ name: 'web_vitals', metric: 'INP', value: 240.5 }),
      rawEvent({ name: 'web_vitals', metric: 'LCP', value: 2500.555 }),
      rawEvent({ name: 'web_vitals', metric: 'CLS', value: 0.123 }),
      rawEvent({ name: 'web_vitals', metric: 'TTFB', value: 120.5 }),
      rawEvent({ name: 'web_vitals', metric: 'TTFB', value: 'bad' }),
      rawEvent({ name: 'web_vitals', metric: 'FCP', value: 999 }),
    ]);
    expect(summary.inpMs).toBe(240.5);
    expect(summary.inpRating).toBeNull();
    expect(summary.lcpMs).toBe(2500.555);
    expect(summary.cls).toBe(0.123);
    expect(summary.ttfbMs).toBe(120.5);
  });

  it('ignores unknown event names', () => {
    const summary = summarizeVitals([rawEvent({ name: 'mystery', value: 1 })]);
    expect(summary).toEqual(summarizeVitals([]));
  });
});

describe('AgentVitals getSummary caching and buffer management', () => {
  it('caches the summary until a new event is emitted and reflects run lifecycle', () => {
    const vitals = createVitals();
    const initial = vitals.getSummary();
    expect(initial).toEqual(summarizeVitals([]));
    expect(vitals.getSummary()).toBe(initial);

    perf.current = 100;
    vitals.taskSubmit({ submitId: 's1', conversationId: 'c1' });
    const afterSubmit = vitals.getSummary();
    expect(afterSubmit).not.toBe(initial);

    perf.current = 110;
    vitals.taskEchoPaint('s1');
    flushFrames();
    perf.current = 150;
    vitals.taskFirstProgressPaint('s1');
    flushFrames();
    expect(vitals.getSummary()).toMatchObject({ echoMs: 10, ttfpMs: 50 });

    perf.current = 200;
    vitals.runStarted({ submitId: 's1', runId: 'r1' });
    const running = vitals.getSummary();
    expect(running).toMatchObject({ runActive: true, activeRunIds: ['r1'], runsStarted: 1 });

    vitals.recordWebVital({ metric: 'INP', value: 180.129, rating: 'good' });
    vitals.recordWebVital({ metric: 'LCP', value: 2500 });
    vitals.recordWebVital({ metric: 'CLS', value: 0.05 });
    vitals.recordWebVital({ metric: 'TTFB', value: 120.5 });
    const withWebVitals = vitals.getSummary();
    expect(withWebVitals).toMatchObject({
      inpMs: 180.13,
      inpRating: 'good',
      lcpMs: 2500,
      cls: 0.05,
      ttfbMs: 120.5,
    });
    expect(vitals.getSummary()).toBe(withWebVitals);

    perf.current = 450;
    vitals.runTerminal('r1', { outcome: 'success' });
    const finished = vitals.getSummary();
    expect(finished).not.toBe(withWebVitals);
    expect(finished).toMatchObject({
      runActive: false,
      activeRunIds: [],
      runsStarted: 1,
      terminals: { success: 1, failed: 0, cancelled: 0 },
      lastTerminal: { run_id: 'r1', outcome: 'success', artifact_opened: false },
      runDurationsMs: [250],
    });
  });

  it('caps the in-memory ring buffer at bufferLimit keeping the newest events', () => {
    const vitals = createVitals({ bufferLimit: 3 });
    for (let i = 0; i < 5; i += 1) {
      vitals.taskSubmit({ submitId: `s${String(i)}`, conversationId: 'c1' });
    }
    const events = vitals.getEvents();
    expect(events).toHaveLength(3);
    expect(events.map((event) => event.submit_id)).toEqual(['s2', 's3', 's4']);
  });
});

describe('AgentVitals subscribe, sink, flush and dispose', () => {
  it('notifies subscribers on emit and isolates throwing listeners', () => {
    const vitals = createVitals();
    const calls: string[] = [];
    const unsubscribeFirst = vitals.subscribe(() => calls.push('first'));
    vitals.subscribe(() => {
      calls.push('throwing');
      throw new Error('listener boom');
    });
    vitals.subscribe(() => calls.push('last'));

    expect(() => vitals.taskSubmit({ submitId: 's1', conversationId: 'c1' })).not.toThrow();
    expect(calls).toEqual(['first', 'throwing', 'last']);

    unsubscribeFirst();
    vitals.taskSubmit({ submitId: 's2', conversationId: 'c1' });
    expect(calls).toEqual(['first', 'throwing', 'last', 'throwing', 'last']);
  });

  it('clears subscribers on dispose and stops notifying', () => {
    const vitals = createVitals();
    const listener = vi.fn();
    vitals.subscribe(listener);
    vitals.taskSubmit({ submitId: 's1', conversationId: 'c1' });
    expect(listener).toHaveBeenCalledTimes(1);
    vitals.dispose();
    vitals.taskSubmit({ submitId: 's2', conversationId: 'c1' });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('flushes the last 50 events to the sink and to storage', () => {
    const vitals = createVitals();
    const sunk: AgentVitalEvent[][] = [];
    vitals.setSink((events) => sunk.push([...events]));
    for (let i = 0; i < 55; i += 1) {
      vitals.taskSubmit({ submitId: `s${String(i)}`, conversationId: 'c1' });
    }
    vitals.flush();
    expect(sunk).toHaveLength(1);
    expect(sunk[0]).toHaveLength(50);
    expect(sunk[0]?.[0]?.submit_id).toBe('s5');
    expect(sunk[0]?.[49]?.submit_id).toBe('s54');
    const stored = JSON.parse(storage.getItem('energent-vitals:last-events') ?? '[]') as AgentVitalEvent[];
    expect(stored).toHaveLength(50);
    expect(stored).toEqual(sunk[0]);
  });

  it('flushes fewer than 50 events unchanged and tolerates storage failures', () => {
    const vitals = createVitals();
    const sunk: AgentVitalEvent[][] = [];
    vitals.setSink((events) => sunk.push([...events]));
    vitals.taskSubmit({ submitId: 's1', conversationId: 'c1' });
    vitals.runStarted({ submitId: 's1', runId: 'r1' });
    storage.failSet = true;
    expect(() => { vitals.flush(); }).not.toThrow();
    expect(sunk).toHaveLength(1);
    expect(sunk[0]?.map((event) => event.name)).toEqual(['task_submit', 'run_started']);
  });

  it('supports clearing the sink and flushing without one', () => {
    const vitals = createVitals();
    const sunk: AgentVitalEvent[][] = [];
    vitals.setSink((events) => sunk.push(events));
    vitals.taskSubmit({ submitId: 's1', conversationId: 'c1' });
    vitals.flush();
    vitals.setSink(null);
    expect(() => { vitals.flush(); }).not.toThrow();
    expect(sunk).toHaveLength(1);
    expect(storage.getItem('energent-vitals:last-events')).not.toBeNull();
  });

  it('flushes on visibilitychange when the document becomes hidden', () => {
    const doc = document as unknown as { visibilityState: string };
    const original = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    let vitals: AgentVitals | null = null;
    try {
      vitals = new AgentVitals({ storage, timeOrigin: 1000 });
      const sunk: AgentVitalEvent[][] = [];
      vitals.setSink((events) => sunk.push([...events]));
      vitals.taskSubmit({ submitId: 's1', conversationId: 'c1' });

      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
      expect(sunk).toHaveLength(0);

      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      expect(sunk).toHaveLength(1);
      expect(sunk[0]?.[0]).toMatchObject({ name: 'task_submit', submit_id: 's1' });

      vitals.dispose();
      document.dispatchEvent(new Event('visibilitychange'));
      expect(sunk).toHaveLength(1);
    } finally {
      if (vitals) vitals.dispose();
      if (original) Object.defineProperty(document, 'visibilityState', original);
      else Reflect.deleteProperty(doc, 'visibilityState');
    }
  });
});

describe('initWebVitals', () => {
  beforeEach(() => {
    webVitalsMocks.onINP.mockClear();
    webVitalsMocks.onLCP.mockClear();
    webVitalsMocks.onCLS.mockClear();
    webVitalsMocks.onTTFB.mockClear();
    vi.stubGlobal(
      'PerformanceObserver',
      class MockPerformanceObserver {
        observe(): void {
          // No-op stub; initWebVitals only checks that PerformanceObserver exists.
        }
        disconnect(): void {
          // No-op stub.
        }
      },
    );
  });

  it('registers INP with reportAllChanges and the other metrics once each', () => {
    const vitals = createVitals();
    initWebVitals(vitals);
    expect(webVitalsMocks.onINP).toHaveBeenCalledTimes(1);
    expect(webVitalsMocks.onINP).toHaveBeenCalledWith(expect.any(Function), { reportAllChanges: true });
    expect(webVitalsMocks.onLCP).toHaveBeenCalledTimes(1);
    expect(webVitalsMocks.onCLS).toHaveBeenCalledTimes(1);
    expect(webVitalsMocks.onTTFB).toHaveBeenCalledTimes(1);
  });

  it('returns early when PerformanceObserver is unavailable', () => {
    vi.stubGlobal('PerformanceObserver', undefined);
    const vitals = createVitals();
    initWebVitals(vitals);
    expect(webVitalsMocks.onINP).not.toHaveBeenCalled();
    expect(webVitalsMocks.onLCP).not.toHaveBeenCalled();
    expect(webVitalsMocks.onCLS).not.toHaveBeenCalled();
    expect(webVitalsMocks.onTTFB).not.toHaveBeenCalled();
  });

  it('swallows registration errors from web-vitals', () => {
    webVitalsMocks.onINP.mockImplementationOnce(() => {
      throw new Error('observer unsupported');
    });
    const vitals = createVitals();
    expect(() => { initWebVitals(vitals); }).not.toThrow();
    expect(webVitalsMocks.onLCP).not.toHaveBeenCalled();
  });

  it('records INP only while a run is active', () => {
    const vitals = createVitals();
    initWebVitals(vitals);
    const reportINP = firstCallback(webVitalsMocks.onINP);

    reportINP({ name: 'INP', value: 150, rating: 'good', attribution: { target: 'body' } });
    expect(vitals.getEvents()).toHaveLength(0);

    vitals.runStarted({ submitId: 's1', runId: 'r1' });
    reportINP({ name: 'INP', value: 180.456, rating: 'needs-improvement', attribution: { target: 'button' } });
    const recorded = vitals.getEvents().filter((event) => event.name === 'web_vitals');
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      metric: 'INP',
      value: 180.46,
      rating: 'needs-improvement',
      run_active: true,
      in_run_window: true,
      attribution: { target: 'button' },
    });

    vitals.runTerminal('r1', { outcome: 'success' });
    reportINP({ name: 'INP', value: 300, rating: 'poor' });
    expect(vitals.getEvents().filter((event) => event.name === 'web_vitals')).toHaveLength(1);
  });

  it('always records LCP, CLS and TTFB with expected fields', () => {
    const vitals = createVitals();
    initWebVitals(vitals);
    const reportLCP = firstCallback(webVitalsMocks.onLCP);
    const reportCLS = firstCallback(webVitalsMocks.onCLS);
    const reportTTFB = firstCallback(webVitalsMocks.onTTFB);

    reportLCP({ name: 'LCP', value: 2500.555, rating: 'needs-improvement', attribution: { element: 'img' } });
    reportCLS({ name: 'CLS', value: 0.1234, rating: 'good', attribution: { ignored: true } });
    reportTTFB({ name: 'TTFB', value: 120.5, rating: 'good', attribution: { url: 'https://example.com' } });

    const events = vitals.getEvents();
    expect(events).toHaveLength(3);
    expect(events[0]).toEqual({
      name: 'web_vitals',
      ts: 1000,
      metric: 'LCP',
      value: 2500.55,
      rating: 'needs-improvement',
      run_active: false,
      attribution: { element: 'img' },
    });
    expect(events[1]).toEqual({
      name: 'web_vitals',
      ts: 1000,
      metric: 'CLS',
      value: 0.12,
      rating: 'good',
      run_active: false,
    });
    expect(events[1]).not.toHaveProperty('attribution');
    expect(events[2]).toEqual({
      name: 'web_vitals',
      ts: 1000,
      metric: 'TTFB',
      value: 120.5,
      rating: 'good',
      run_active: false,
      attribution: { url: 'https://example.com' },
    });
  });
});
