import { z } from 'zod';
import { taskScenarioSchema } from '../../api/types';
import { questionAnswerRecordSchema, timelineItemSchema, type QuestionAnswerRecord } from '../events/timelineTypes';
import type { RunState } from './streamReducer';

/* ---------------------------------------------------------------------------
 * Best-effort persistence of run overlays + local question answers.
 * Everything read back is validated with the same zod schemas the wire uses.
 * ------------------------------------------------------------------------- */

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const RUN_PREFIX = 'energent:run:';
const ACTIVE_PREFIX = 'energent:active-run:';
const CONV_RUNS_PREFIX = 'energent:conv-runs:';
const ANSWERS_KEY = 'energent:question-answers';
const MAX_RUNS_PER_CONVERSATION = 12;
const SCHEMA_VERSION = 2;

const scenarioSchema = taskScenarioSchema.nullish().transform((value) => value ?? null);

const persistedRunSchema = z.object({
  version: z.literal(SCHEMA_VERSION),
  runId: z.string().min(1),
  conversationId: z.string().min(1),
  submitId: z.string().min(1),
  prompt: z.string(),
  scenario: scenarioSchema,
  status: z.enum(['running', 'success', 'failed', 'cancelled']),
  lastEventId: z.number().int().nonnegative(),
  items: z.array(timelineItemSchema),
  error: z.string().nullable(),
  errorCode: z.string().nullable(),
  createdAt: z.number().nonnegative(),
  updatedAt: z.number().nonnegative(),
  terminalSeen: z.boolean(),
});

export type QuestionAnswersMap = Record<string, QuestionAnswerRecord[]>;

const questionAnswersSchema = z.record(z.string(), z.array(questionAnswerRecordSchema));

function browserStorage(): KeyValueStorage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* blocked */
  }
  return null;
}

function readRaw(key: string, storage: KeyValueStorage | null): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeRaw(key: string, value: string, storage: KeyValueStorage | null): void {
  try {
    storage?.setItem(key, value);
  } catch {
    /* quota or private mode — persistence is best-effort */
  }
}

function removeRaw(key: string, storage: KeyValueStorage | null): void {
  try {
    storage?.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function loadRunState(runId: string, storage: KeyValueStorage | null = browserStorage()): RunState | null {
  const raw = readRaw(`${RUN_PREFIX}${runId}`, storage);
  if (!raw) return null;
  try {
    const parsed = persistedRunSchema.safeParse(JSON.parse(raw) as unknown);
    if (!parsed.success) return null;
    const data = parsed.data;
    return {
      runId: data.runId,
      conversationId: data.conversationId,
      submitId: data.submitId,
      prompt: data.prompt,
      scenario: data.scenario,
      status: data.status,
      lastEventId: data.lastEventId,
      buffer: {},
      items: data.items,
      error: data.error,
      errorCode: data.errorCode,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
      terminalSeen: data.terminalSeen,
      pending: false,
    };
  } catch {
    return null;
  }
}

/** Persists a run overlay (pending runs have no durable task id yet and are skipped). */
export function saveRunState(state: RunState, storage: KeyValueStorage | null = browserStorage()): void {
  if (state.pending) return;
  const persisted = {
    version: SCHEMA_VERSION,
    runId: state.runId,
    conversationId: state.conversationId,
    submitId: state.submitId,
    prompt: state.prompt,
    scenario: state.scenario,
    status: state.status,
    lastEventId: state.lastEventId,
    items: state.items,
    error: state.error,
    errorCode: state.errorCode,
    createdAt: state.createdAt,
    updatedAt: state.updatedAt,
    terminalSeen: state.terminalSeen,
  };
  writeRaw(`${RUN_PREFIX}${state.runId}`, JSON.stringify(persisted), storage);
}

export function deleteRunState(runId: string, storage: KeyValueStorage | null = browserStorage()): void {
  removeRaw(`${RUN_PREFIX}${runId}`, storage);
}

export function getActiveRunId(conversationId: string, storage: KeyValueStorage | null = browserStorage()): string | null {
  return readRaw(`${ACTIVE_PREFIX}${conversationId}`, storage);
}

export function setActiveRunId(conversationId: string, runId: string, storage: KeyValueStorage | null = browserStorage()): void {
  writeRaw(`${ACTIVE_PREFIX}${conversationId}`, runId, storage);
}

/** Clears the active pointer only when it still points at `runId` (multi-tab safe). */
export function clearActiveRunId(conversationId: string, runId: string, storage: KeyValueStorage | null = browserStorage()): void {
  if (getActiveRunId(conversationId, storage) === runId) {
    removeRaw(`${ACTIVE_PREFIX}${conversationId}`, storage);
  }
}

export function loadConversationRunIds(conversationId: string, storage: KeyValueStorage | null = browserStorage()): string[] {
  const raw = readRaw(`${CONV_RUNS_PREFIX}${conversationId}`, storage);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is string => typeof value === 'string');
  } catch {
    return [];
  }
}

export function saveConversationRunIds(conversationId: string, runIds: readonly string[], storage: KeyValueStorage | null = browserStorage()): void {
  const capped = runIds.slice(-MAX_RUNS_PER_CONVERSATION);
  writeRaw(`${CONV_RUNS_PREFIX}${conversationId}`, JSON.stringify(capped), storage);
}

export function loadQuestionAnswers(storage: KeyValueStorage | null = browserStorage()): QuestionAnswersMap {
  const raw = readRaw(ANSWERS_KEY, storage);
  if (!raw) return {};
  try {
    const parsed = questionAnswersSchema.safeParse(JSON.parse(raw) as unknown);
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export function saveQuestionAnswers(answers: QuestionAnswersMap, storage: KeyValueStorage | null = browserStorage()): void {
  writeRaw(ANSWERS_KEY, JSON.stringify(answers), storage);
}
