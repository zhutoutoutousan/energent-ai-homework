import { afterEach, describe, expect, it } from 'vitest';
import type { RunState } from './streamReducer';
import {
  clearActiveRunId,
  deleteRunState,
  getActiveRunId,
  loadConversationRunIds,
  loadQuestionAnswers,
  loadRunState,
  saveConversationRunIds,
  saveQuestionAnswers,
  saveRunState,
  setActiveRunId,
  type KeyValueStorage,
} from './runPersistence';

type FailMode = 'get' | 'set' | 'remove';

class MemoryStorage implements KeyValueStorage {
  readonly data = new Map<string, string>();
  readonly failModes = new Set<FailMode>();

  getItem(key: string): string | null {
    if (this.failModes.has('get')) throw new Error('get blocked');
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failModes.has('set')) throw new Error('set blocked');
    this.data.set(key, value);
  }

  removeItem(key: string): void {
    if (this.failModes.has('remove')) throw new Error('remove blocked');
    this.data.delete(key);
  }
}

function runState(overrides: Partial<RunState> = {}): RunState {
  return {
    runId: 'run_1',
    conversationId: 'conv_1',
    submitId: 'sub_1',
    prompt: 'Make a box',
    scenario: 'happy',
    status: 'success',
    lastEventId: 4,
    buffer: {},
    items: [
      { id: 'user:1', type: 'user', text: 'Make a box' },
      { id: 'msg:m1:assistant', type: 'assistant', text: 'Done', streaming: false },
    ],
    error: null,
    errorCode: null,
    createdAt: 100,
    updatedAt: 200,
    terminalSeen: true,
    pending: false,
    ...overrides,
  };
}

function persistedObject(): Record<string, unknown> {
  return {
    version: 2,
    runId: 'run_1',
    conversationId: 'conv_1',
    submitId: 'sub_1',
    prompt: 'Make a box',
    scenario: 'happy',
    status: 'success',
    lastEventId: 4,
    items: [{ id: 'user:1', type: 'user', text: 'hi' }],
    error: null,
    errorCode: null,
    createdAt: 1,
    updatedAt: 2,
    terminalSeen: true,
  };
}

function seedRaw(storage: MemoryStorage, raw: string): void {
  storage.data.set('energent:run:run_1', raw);
}

function seedPersisted(storage: MemoryStorage, overrides: Record<string, unknown> = {}): void {
  seedRaw(storage, JSON.stringify({ ...persistedObject(), ...overrides }));
}

function seedWithoutScenario(storage: MemoryStorage): void {
  const obj = persistedObject();
  delete obj.scenario;
  seedRaw(storage, JSON.stringify(obj));
}

afterEach(() => {
  localStorage.clear();
});

describe('run state persistence round-trip', () => {
  it('saves and loads a validated run overlay under the versioned key', () => {
    const storage = new MemoryStorage();
    const state = runState();
    saveRunState(state, storage);
    const raw = storage.getItem('energent:run:run_1');
    expect(raw).not.toBeNull();
    const persisted = JSON.parse(raw ?? '{}') as Record<string, unknown>;
    expect(persisted.version).toBe(2);
    expect(persisted.pending).toBeUndefined();
    expect(persisted.buffer).toBeUndefined();
    expect(loadRunState('run_1', storage)).toEqual(state);
  });

  it('round-trips every run status and nullable fields', () => {
    const storage = new MemoryStorage();
    for (const [status, error, errorCode] of [
      ['running', null, null],
      ['failed', 'boom', 'stream_error'],
      ['cancelled', null, null],
      ['success', null, null],
    ] as const) {
      const state = runState({ status, error, errorCode, scenario: null, pending: false });
      saveRunState(state, storage);
      const loaded = loadRunState('run_1', storage);
      expect(loaded).not.toBeNull();
      expect(loaded?.status).toBe(status);
      expect(loaded?.error).toBe(error);
      expect(loaded?.errorCode).toBe(errorCode);
      expect(loaded?.scenario).toBeNull();
    }
  });

  it('round-trips wire scenarios', () => {
    const storage = new MemoryStorage();
    for (const scenario of ['happy', 'slow_start', 'burst', 'tool_error', 'drop', 'long_history'] as const) {
      saveRunState(runState({ scenario }), storage);
      expect(loadRunState('run_1', storage)?.scenario).toBe(scenario);
    }
  });

  it('skips persisting pending runs', () => {
    const storage = new MemoryStorage();
    saveRunState(runState({ pending: true, status: 'running' }), storage);
    expect(storage.data.size).toBe(0);
    expect(loadRunState('run_1', storage)).toBeNull();
  });

  it('does not carry the in-memory buffer or pending flag into loaded state', () => {
    const storage = new MemoryStorage();
    seedPersisted(storage, { pending: true, buffer: { 3: { type: 'task_ended' } }, extra: 'x' });
    const loaded = loadRunState('run_1', storage);
    expect(loaded).toMatchObject({ buffer: {}, pending: false, runId: 'run_1' });
    expect(loaded?.items).toEqual([{ id: 'user:1', type: 'user', text: 'hi' }]);
  });

  it('treats a missing scenario field as null but rejects unknown scenario values', () => {
    const storage = new MemoryStorage();
    seedWithoutScenario(storage);
    expect(loadRunState('run_1', storage)?.scenario).toBeNull();

    seedPersisted(storage, { scenario: 'mystery' });
    expect(loadRunState('run_1', storage)).toBeNull();

    seedPersisted(storage, { scenario: null });
    expect(loadRunState('run_1', storage)?.scenario).toBeNull();
  });

  it('accepts items and strips unknown item properties', () => {
    const storage = new MemoryStorage();
    seedPersisted(storage, {
      items: [
        { id: 'user:1', type: 'user', text: 'hi', extra: 'ignored' },
        { id: 'tool:c1', type: 'tool', action: 'read', label: 'Reading', status: 'done' },
      ],
    });
    const loaded = loadRunState('run_1', storage);
    expect(loaded?.items).toEqual([
      { id: 'user:1', type: 'user', text: 'hi' },
      { id: 'tool:c1', type: 'tool', action: 'read', label: 'Reading', status: 'done' },
    ]);
  });

  it('returns null when no run is stored', () => {
    const storage = new MemoryStorage();
    expect(loadRunState('missing', storage)).toBeNull();
  });
});

describe('run state persistence validation', () => {
  it('rejects corrupt JSON', () => {
    const storage = new MemoryStorage();
    seedRaw(storage, '{not json');
    expect(loadRunState('run_1', storage)).toBeNull();
  });

  it('rejects every schema violation', () => {
    const invalidCases: Record<string, unknown>[] = [
      { version: 1 },
      { version: 3 },
      { version: '2' },
      { runId: '' },
      { runId: 5 },
      { conversationId: '' },
      { submitId: '' },
      { prompt: 42 },
      { status: 'unknown' },
      { lastEventId: -1 },
      { lastEventId: 1.5 },
      { lastEventId: '4' },
      { items: 'not-array' },
      { items: [{ id: 'x', type: 'mystery' }] },
      { items: [{ id: '', type: 'user', text: 'x' }] },
      { error: 5 },
      { errorCode: 5 },
      { createdAt: -1 },
      { updatedAt: -1 },
      { createdAt: 'now' },
      { terminalSeen: 'yes' },
    ];
    for (const overrides of invalidCases) {
      const storage = new MemoryStorage();
      seedPersisted(storage, overrides);
      expect(loadRunState('run_1', storage), JSON.stringify(overrides)).toBeNull();
    }
  });

  it('accepts null error fields and empty item lists', () => {
    const storage = new MemoryStorage();
    seedPersisted(storage, { error: null, errorCode: null, items: [], lastEventId: 0, createdAt: 0, updatedAt: 0 });
    expect(loadRunState('run_1', storage)).toMatchObject({
      error: null,
      errorCode: null,
      items: [],
      lastEventId: 0,
      createdAt: 0,
      updatedAt: 0,
    });
  });
});

describe('run state storage failure safety', () => {
  it('swallows storage exceptions on read and write', () => {
    const storage = new MemoryStorage();
    storage.failModes.add('get');
    expect(loadRunState('run_1', storage)).toBeNull();
    expect(getActiveRunId('conv_1', storage)).toBeNull();
    expect(loadConversationRunIds('conv_1', storage)).toEqual([]);
    expect(loadQuestionAnswers(storage)).toEqual({});

    storage.failModes.clear();
    storage.failModes.add('set');
    expect(() => { saveRunState(runState(), storage); }).not.toThrow();
    expect(() => { setActiveRunId('conv_1', 'run_1', storage); }).not.toThrow();
    expect(() => { saveConversationRunIds('conv_1', ['run_1'], storage); }).not.toThrow();
    expect(() => { saveQuestionAnswers({ a: [{ question: 'q', answers: ['a'] }] }, storage); }).not.toThrow();

    storage.failModes.clear();
    storage.failModes.add('remove');
    expect(() => { deleteRunState('run_1', storage); }).not.toThrow();
    expect(() => { clearActiveRunId('conv_1', 'run_1', storage); }).not.toThrow();
  });

  it('treats null storage as a safe no-op', () => {
    expect(loadRunState('run_1', null)).toBeNull();
    expect(() => { saveRunState(runState(), null); }).not.toThrow();
    expect(() => { deleteRunState('run_1', null); }).not.toThrow();
    expect(getActiveRunId('conv_1', null)).toBeNull();
    expect(() => { setActiveRunId('conv_1', 'run_1', null); }).not.toThrow();
    expect(() => { clearActiveRunId('conv_1', 'run_1', null); }).not.toThrow();
    expect(loadConversationRunIds('conv_1', null)).toEqual([]);
    expect(() => { saveConversationRunIds('conv_1', ['run_1'], null); }).not.toThrow();
    expect(loadQuestionAnswers(null)).toEqual({});
    expect(() => { saveQuestionAnswers({}, null); }).not.toThrow();
  });

  it('deletes only the requested run key', () => {
    const storage = new MemoryStorage();
    saveRunState(runState({ runId: 'run_1' }), storage);
    saveRunState(runState({ runId: 'run_2' }), storage);
    deleteRunState('run_1', storage);
    expect(loadRunState('run_1', storage)).toBeNull();
    expect(loadRunState('run_2', storage)?.runId).toBe('run_2');
  });
});

describe('active run pointer', () => {
  it('sets, reads and overwrites the active run per conversation', () => {
    const storage = new MemoryStorage();
    expect(getActiveRunId('conv_1', storage)).toBeNull();
    setActiveRunId('conv_1', 'run_1', storage);
    setActiveRunId('conv_2', 'run_2', storage);
    expect(getActiveRunId('conv_1', storage)).toBe('run_1');
    expect(getActiveRunId('conv_2', storage)).toBe('run_2');
    expect(storage.data.has('energent:active-run:conv_1')).toBe(true);
    setActiveRunId('conv_1', 'run_3', storage);
    expect(getActiveRunId('conv_1', storage)).toBe('run_3');
  });

  it('clears only when the pointer still matches the given run id (multi-tab safe)', () => {
    const storage = new MemoryStorage();
    setActiveRunId('conv_1', 'run_2', storage);
    clearActiveRunId('conv_1', 'run_1', storage);
    expect(getActiveRunId('conv_1', storage)).toBe('run_2');
    clearActiveRunId('conv_1', 'run_2', storage);
    expect(getActiveRunId('conv_1', storage)).toBeNull();
    clearActiveRunId('conv_1', 'run_2', storage);
    expect(getActiveRunId('conv_1', storage)).toBeNull();
  });
});

describe('conversation run id index', () => {
  it('returns an empty list for missing, corrupt or non-array values', () => {
    const storage = new MemoryStorage();
    expect(loadConversationRunIds('conv_1', storage)).toEqual([]);

    storage.data.set('energent:conv-runs:conv_1', '{broken');
    expect(loadConversationRunIds('conv_1', storage)).toEqual([]);

    storage.data.set('energent:conv-runs:conv_1', '{"a":1}');
    expect(loadConversationRunIds('conv_1', storage)).toEqual([]);

    storage.data.set('energent:conv-runs:conv_1', '"run_1"');
    expect(loadConversationRunIds('conv_1', storage)).toEqual([]);
  });

  it('filters non-string entries when reading', () => {
    const storage = new MemoryStorage();
    storage.data.set('energent:conv-runs:conv_1', '["run_1", 2, null, ["x"], {"a":1}, "run_2"]');
    expect(loadConversationRunIds('conv_1', storage)).toEqual(['run_1', 'run_2']);
  });

  it('round-trips up to 12 run ids', () => {
    const storage = new MemoryStorage();
    const ids = Array.from({ length: 12 }, (_, index) => `run_${String(index + 1)}`);
    saveConversationRunIds('conv_1', ids, storage);
    expect(storage.data.has('energent:conv-runs:conv_1')).toBe(true);
    expect(loadConversationRunIds('conv_1', storage)).toEqual(ids);
  });

  it('caps stored run ids to the most recent 12', () => {
    const storage = new MemoryStorage();
    const ids = Array.from({ length: 15 }, (_, index) => `run_${String(index + 1)}`);
    saveConversationRunIds('conv_1', ids, storage);
    const loaded = loadConversationRunIds('conv_1', storage);
    expect(loaded).toHaveLength(12);
    expect(loaded).toEqual(ids.slice(-12));
    expect(loaded[0]).toBe('run_4');
    expect(loaded[11]).toBe('run_15');
  });

  it('persists an empty list and overwrites previous entries', () => {
    const storage = new MemoryStorage();
    saveConversationRunIds('conv_1', ['run_1', 'run_2'], storage);
    saveConversationRunIds('conv_1', ['run_3'], storage);
    expect(loadConversationRunIds('conv_1', storage)).toEqual(['run_3']);
    saveConversationRunIds('conv_1', [], storage);
    expect(loadConversationRunIds('conv_1', storage)).toEqual([]);
  });
});

describe('question answers persistence', () => {
  it('saves and loads question answers', () => {
    const storage = new MemoryStorage();
    const answers = {
      call_q1: [{ question: 'Which color?', answers: ['Red', 'Blue'] }],
      call_q2: [
        { question: 'Size?', answers: ['Large'] },
        { question: 'Extras?', answers: [] },
      ],
    };
    saveQuestionAnswers(answers, storage);
    expect(storage.data.has('energent:question-answers')).toBe(true);
    expect(loadQuestionAnswers(storage)).toEqual(answers);
  });

  it('round-trips an empty map', () => {
    const storage = new MemoryStorage();
    saveQuestionAnswers({}, storage);
    expect(loadQuestionAnswers(storage)).toEqual({});
  });

  it('returns an empty map for missing, corrupt or invalid data', () => {
    const storage = new MemoryStorage();
    expect(loadQuestionAnswers(storage)).toEqual({});

    const invalid: string[] = [
      '{broken',
      '[]',
      'null',
      '"text"',
      '{"call_q": "not-array"}',
      '{"call_q": [{"question": "Q?"}]}',
      '{"call_q": [{"answers": ["A"]}]}',
      '{"call_q": [{"question": "Q?", "answers": "A"}]}',
      '{"call_q": [{"question": "Q?", "answers": [1]}]}',
    ];
    for (const raw of invalid) {
      storage.data.set('energent:question-answers', raw);
      expect(loadQuestionAnswers(storage), raw).toEqual({});
    }
  });

  it('strips unknown properties from answer records', () => {
    const storage = new MemoryStorage();
    storage.data.set(
      'energent:question-answers',
      '{"call_q":[{"question":"Q?","answers":["A"],"extra":true}]}',
    );
    expect(loadQuestionAnswers(storage)).toEqual({ call_q: [{ question: 'Q?', answers: ['A'] }] });
  });
});

describe('default browser localStorage storage', () => {
  it('uses window.localStorage when no storage argument is supplied', () => {
    saveRunState(runState());
    expect(localStorage.getItem('energent:run:run_1')).not.toBeNull();
    expect(loadRunState('run_1')).toEqual(runState());
    deleteRunState('run_1');
    expect(localStorage.getItem('energent:run:run_1')).toBeNull();

    setActiveRunId('conv_1', 'run_1');
    expect(getActiveRunId('conv_1')).toBe('run_1');
    clearActiveRunId('conv_1', 'run_1');
    expect(getActiveRunId('conv_1')).toBeNull();

    saveConversationRunIds('conv_1', ['run_1', 'run_2']);
    expect(loadConversationRunIds('conv_1')).toEqual(['run_1', 'run_2']);

    saveQuestionAnswers({ call_q: [{ question: 'Q?', answers: ['A'] }] });
    expect(loadQuestionAnswers()).toEqual({ call_q: [{ question: 'Q?', answers: ['A'] }] });
  });
});
