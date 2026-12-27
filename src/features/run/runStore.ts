import { create } from 'zustand';
import type { TaskScenario } from '../../api/types';
import { makeErrorItem } from '../events/timelineBuilder';
import type { QuestionAnswerRecord, TimelineItem, UserItem } from '../events/timelineTypes';
import {
  clearActiveRunId,
  getActiveRunId,
  loadConversationRunIds,
  loadQuestionAnswers,
  loadRunState,
  saveConversationRunIds,
  saveQuestionAnswers,
  saveRunState,
  setActiveRunId,
  type QuestionAnswersMap,
} from './runPersistence';
import { createRunState, finalizeRun, type RunState, type RunStatus } from './streamReducer';

export type ConnectionStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'stalled' | 'closed';

export interface ConnectionState {
  status: ConnectionStatus;
  attempt: number;
  resynced: boolean;
  stalledSince: number | null;
  error: string | null;
  updatedAt: number;
}

export interface PendingFirstProgress {
  submitId: string;
  conversationId: string;
  runId: string | null;
}

const DEFAULT_CONNECTION: ConnectionState = {
  status: 'idle',
  attempt: 0,
  resynced: false,
  stalledSince: null,
  error: null,
  updatedAt: 0,
};

export const INTERRUPTED_MESSAGE =
  'This run was interrupted — the server no longer has it. The mock backend keeps runs in memory, so a reload or another tab ends them. Your streamed output is kept below.';

export interface StartPendingInput {
  conversationId: string;
  submitId: string;
  prompt: string;
  scenario: TaskScenario | null;
  createdAt: number;
}

export interface RunStoreState {
  runs: Record<string, RunState>;
  conversationRuns: Record<string, string[]>;
  activeByConversation: Record<string, string | null>;
  connections: Record<string, ConnectionState>;
  pendingFirstProgress: Record<string, PendingFirstProgress>;
  answers: QuestionAnswersMap;
  hydrated: Record<string, boolean>;

  hydrateConversation: (conversationId: string) => string | null;
  startPendingRun: (input: StartPendingInput) => RunState;
  commitTaskAck: (submitId: string, taskId: string) => RunState | null;
  failPendingRun: (submitId: string, message: string) => void;
  replaceRun: (run: RunState) => void;
  setConnection: (runId: string, patch: Partial<ConnectionState>) => void;
  finishRun: (runId: string, status: Exclude<RunStatus, 'running'>, error: string | null, errorCode?: string | null) => void;
  markFirstProgressMeasured: (submitId: string) => void;
  answerQuestion: (itemId: string, answers: QuestionAnswerRecord[]) => void;
  resetAll: () => void;
}

function replaceRunId(list: readonly string[], from: string, to: string): string[] {
  const withoutPending = list.filter((id) => id !== from);
  if (withoutPending.includes(to)) return withoutPending;
  return [...withoutPending, to];
}

function addUnique(list: readonly string[], id: string): string[] {
  return list.includes(id) ? [...list] : [...list, id];
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const next: Record<string, T> = {};
  for (const [existingKey, value] of Object.entries(record)) {
    if (existingKey !== key) next[existingKey] = value;
  }
  return next;
}

export const useRunStore = create<RunStoreState>((set, get) => ({
  runs: {},
  conversationRuns: {},
  activeByConversation: {},
  connections: {},
  pendingFirstProgress: {},
  answers: loadQuestionAnswers(),
  hydrated: {},

  hydrateConversation: (conversationId) => {
    const current = get();
    if (current.hydrated[conversationId] === true) {
      return current.activeByConversation[conversationId] ?? null;
    }

    const storedIds = loadConversationRunIds(conversationId);
    const loadedRuns: Record<string, RunState> = {};
    const validIds: string[] = [];
    for (const runId of storedIds) {
      const state = loadRunState(runId);
      if (state?.conversationId === conversationId) {
        // A run persisted as "running" may have vanished with the server (mock
        // tasks live in page memory). It stays resumable until the reconnect
        // attempt confirms whether the server still knows it.
        loadedRuns[runId] = state;
        validIds.push(runId);
      }
    }

    let activeId = getActiveRunId(conversationId);
    if (activeId && loadedRuns[activeId]?.status !== 'running') {
      clearActiveRunId(conversationId, activeId);
      activeId = null;
    }
    if (!activeId) {
      for (let i = validIds.length - 1; i >= 0; i -= 1) {
        const id = validIds[i];
        if (id !== undefined && loadedRuns[id]?.status === 'running') {
          activeId = id;
          break;
        }
      }
    }
    if (activeId && !validIds.includes(activeId)) validIds.push(activeId);
    if (activeId) setActiveRunId(conversationId, activeId);

    set((state) => ({
      runs: { ...state.runs, ...loadedRuns },
      conversationRuns: { ...state.conversationRuns, [conversationId]: validIds },
      activeByConversation: { ...state.activeByConversation, [conversationId]: activeId },
      hydrated: { ...state.hydrated, [conversationId]: true },
    }));
    return activeId;
  },

  startPendingRun: ({ conversationId, submitId, prompt, scenario, createdAt }) => {
    const echo: UserItem = {
      id: `msg_${submitId}`,
      type: 'user',
      text: prompt,
      pending: true,
      createdAt: new Date(createdAt).toISOString(),
    };
    const run = createRunState({
      runId: submitId,
      conversationId,
      submitId,
      prompt,
      scenario,
      createdAt,
      pending: true,
      items: [echo],
    });
    set((state) => ({
      runs: { ...state.runs, [submitId]: run },
      conversationRuns: {
        ...state.conversationRuns,
        [conversationId]: addUnique(state.conversationRuns[conversationId] ?? [], submitId),
      },
      activeByConversation: { ...state.activeByConversation, [conversationId]: submitId },
      connections: {
        ...state.connections,
        [submitId]: { ...DEFAULT_CONNECTION, status: 'connecting', updatedAt: createdAt },
      },
      pendingFirstProgress: {
        ...state.pendingFirstProgress,
        [submitId]: { submitId, conversationId, runId: null },
      },
    }));
    return run;
  },

  commitTaskAck: (submitId, taskId) => {
    const state = get();
    const pending = state.runs[submitId];
    if (pending?.pending !== true) return null;
    const committed: RunState = {
      ...pending,
      runId: taskId,
      pending: false,
      items: pending.items.map((item): TimelineItem => (item.type === 'user' && item.pending === true ? { ...item, pending: false } : item)),
      updatedAt: Date.now(),
    };
    const convId = pending.conversationId;
    const convRuns = replaceRunId(state.conversationRuns[convId] ?? [], submitId, taskId);
    const active = state.activeByConversation[convId] === submitId ? taskId : (state.activeByConversation[convId] ?? null);
    const pendingProgress = state.pendingFirstProgress[submitId];

    saveRunState(committed);
    saveConversationRunIds(convId, convRuns);
    if (active === taskId) setActiveRunId(convId, taskId);

    set((current) => ({
      runs: { ...withoutKey(current.runs, submitId), [taskId]: committed },
      conversationRuns: { ...current.conversationRuns, [convId]: convRuns },
      activeByConversation: { ...current.activeByConversation, [convId]: active },
      connections: {
        ...withoutKey(current.connections, submitId),
        [taskId]: { ...DEFAULT_CONNECTION, status: 'connecting', updatedAt: Date.now() },
      },
      pendingFirstProgress: pendingProgress
        ? { ...withoutKey(current.pendingFirstProgress, submitId), [submitId]: { ...pendingProgress, runId: taskId } }
        : current.pendingFirstProgress,
    }));
    return committed;
  },

  failPendingRun: (submitId, message) => {
    const state = get();
    const pending = state.runs[submitId];
    if (pending?.pending !== true) return;
    const errorItem = makeErrorItem(`err_${submitId}`, message, {
      title: 'Could not start the run',
      retryable: true,
    });
    const failed: RunState = finalizeRun(
      { ...pending, items: [...pending.items, errorItem], error: message, errorCode: 'submit_failed' },
      'failed',
      { error: message, errorCode: 'submit_failed' },
    );
    const active = state.activeByConversation[pending.conversationId];
    if (active === submitId) clearActiveRunId(pending.conversationId, submitId);

    set((current) => ({
      runs: { ...current.runs, [submitId]: failed },
      activeByConversation: {
        ...current.activeByConversation,
        [pending.conversationId]: active === submitId ? null : (active ?? null),
      },
      connections: {
        ...current.connections,
        [submitId]: {
          ...(current.connections[submitId] ?? DEFAULT_CONNECTION),
          status: 'closed',
          error: message,
          attempt: 0,
          updatedAt: Date.now(),
        },
      },
      pendingFirstProgress: withoutKey(current.pendingFirstProgress, submitId),
    }));
  },

  replaceRun: (run) => {
    set((state) => ({ runs: { ...state.runs, [run.runId]: run } }));
  },

  setConnection: (runId, patch) => {
    set((state) => ({
      connections: {
        ...state.connections,
        [runId]: {
          ...(state.connections[runId] ?? DEFAULT_CONNECTION),
          ...patch,
          updatedAt: Date.now(),
        },
      },
    }));
  },

  finishRun: (runId, status, error, errorCode = null) => {
    const state = get();
    const run = state.runs[runId];
    if (!run) return;
    const finished = finalizeRun(run, status, { error, errorCode });
    const active = state.activeByConversation[run.conversationId];
    let nextActive: string | null = active ?? null;
    if (active === runId) {
      nextActive = null;
      clearActiveRunId(run.conversationId, runId);
    }
    if (!finished.pending && run.runId !== run.submitId) saveRunState(finished);

    set((current) => ({
      runs: { ...current.runs, [runId]: finished },
      activeByConversation: { ...current.activeByConversation, [run.conversationId]: nextActive },
      connections: {
        ...current.connections,
        [runId]: {
          ...(current.connections[runId] ?? DEFAULT_CONNECTION),
          status: 'closed',
          attempt: 0,
          stalledSince: null,
          error: null,
          updatedAt: Date.now(),
        },
      },
      pendingFirstProgress: withoutKey(current.pendingFirstProgress, run.submitId),
    }));
  },

  markFirstProgressMeasured: (submitId) => {
    set((state) => ({ pendingFirstProgress: withoutKey(state.pendingFirstProgress, submitId) }));
  },

  answerQuestion: (itemId, answers) => {
    const next = { ...get().answers, [itemId]: answers };
    saveQuestionAnswers(next);
    set({ answers: next });
  },

  resetAll: () => {
    set({
      runs: {},
      conversationRuns: {},
      activeByConversation: {},
      connections: {},
      pendingFirstProgress: {},
      answers: {},
      hydrated: {},
    });
  },
}));
