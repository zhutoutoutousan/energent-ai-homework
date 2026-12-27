import type { z } from 'zod';
import { apiUrl, endpoints } from './endpoints';
import {
  conversationsSchema,
  createTaskResponseSchema,
  messagesPageSchema,
  subagentEventsSchema,
  type ConversationSummary,
  type CreateTaskRequest,
  type CreateTaskResponse,
  type MessagesPage,
  type WireEvent,
} from './types';

export type ApiErrorCode =
  | 'NETWORK'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'HTTP'
  | 'INVALID_JSON'
  | 'INVALID_RESPONSE';

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number | undefined;
  readonly retryable: boolean;
  /** Server-provided `{ detail }` message, when present. */
  readonly detail: string | undefined;

  constructor(
    message: string,
    options: {
      code: ApiErrorCode;
      status?: number | undefined;
      retryable?: boolean;
      detail?: string | undefined;
      cause?: unknown;
    },
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ApiError';
    this.code = options.code;
    this.status = options.status;
    this.retryable =
      options.retryable ??
      (options.code === 'NETWORK' || options.code === 'TIMEOUT' || options.code === 'INVALID_JSON');
    this.detail = options.detail;
  }
}

const DEFAULT_TIMEOUT_MS = 20_000;

export interface RequestOptions {
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
}

function linkAbort(
  external: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void; timedOut: () => boolean } {
  const controller = new AbortController();
  let didTimeout = false;
  const timer = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => {
    controller.abort();
  };
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener('abort', onExternalAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      external?.removeEventListener('abort', onExternalAbort);
    },
    timedOut: () => didTimeout,
  };
}

async function readErrorDetail(response: Response): Promise<string | undefined> {
  try {
    const text = await response.text();
    if (!text) return undefined;
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && 'detail' in parsed) {
      const detail = parsed.detail;
      if (typeof detail === 'string' && detail.length > 0) return detail;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

async function httpError(response: Response): Promise<ApiError> {
  const detail = await readErrorDetail(response);
  const status = response.status;
  return new ApiError(detail ?? `The server responded with ${String(status)}.`, {
    code: 'HTTP',
    status,
    retryable: status >= 500 || status === 429 || status === 408,
    detail,
  });
}

async function performFetch(
  input: { url: string; init: RequestInit; signal?: AbortSignal | undefined; timeoutMs?: number | undefined },
): Promise<Response> {
  const { signal, cleanup, timedOut } = linkAbort(input.signal, input.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    return await fetch(input.url, { ...input.init, signal });
  } catch (error) {
    if (timedOut()) {
      throw new ApiError('The request timed out.', { code: 'TIMEOUT', retryable: true, cause: error });
    }
    if (input.signal?.aborted) {
      throw new ApiError('The request was cancelled.', { code: 'ABORTED', retryable: false, cause: error });
    }
    throw new ApiError('Network error — check your connection and try again.', {
      code: 'NETWORK',
      retryable: true,
      cause: error,
    });
  } finally {
    cleanup();
  }
}

function parsePayload<T>(payload: unknown, schema: z.ZodType<T, z.ZodTypeDef, unknown>, status: number): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const detail = firstIssue ? `${firstIssue.path.join('.') || '(root)'}: ${firstIssue.message}` : 'unknown';
    throw new ApiError(`Unexpected response shape (${detail}).`, {
      code: 'INVALID_RESPONSE',
      status,
      retryable: false,
      cause: parsed.error,
    });
  }
  return parsed.data;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    throw new ApiError('The server returned malformed JSON.', {
      code: 'INVALID_JSON',
      status: response.status,
      retryable: true,
      cause: error,
    });
  }
}

async function requestJson<T>(path: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, options: RequestOptions = {}): Promise<T> {
  const response = await performFetch({
    url: apiUrl(path),
    init: { method: 'GET', headers: { Accept: 'application/json' }, credentials: 'same-origin' },
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  if (!response.ok) throw await httpError(response);
  return parsePayload(await readJson(response), schema, response.status);
}

async function requestMutation<T>(
  path: string,
  body: unknown,
  options: RequestOptions = {},
): Promise<T> {
  const response = await performFetch({
    url: apiUrl(path),
    init: {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
    },
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  if (!response.ok) throw await httpError(response);
  return await readJson(response) as T;
}

async function requestNoContent(path: string, options: RequestOptions = {}): Promise<void> {
  const response = await performFetch({
    url: apiUrl(path),
    init: { method: 'POST', headers: { Accept: 'application/json' }, body: '{}', credentials: 'same-origin' },
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  if (!response.ok) throw await httpError(response);
}

/* --- Public API surface — the only thing UI/query code imports -------------- */

export const api = {
  listConversations(options?: RequestOptions): Promise<ConversationSummary[]> {
    return requestJson(endpoints.conversations, conversationsSchema, options);
  },

  fetchMessages(
    conversationId: string,
    query: { limit?: number; cursor?: string | null } = {},
    options?: RequestOptions,
  ): Promise<MessagesPage> {
    return requestJson(endpoints.sharedMessages(conversationId, query), messagesPageSchema, options);
  },

  fetchSubagentEvents(
    conversationId: string,
    callId: string,
    options?: RequestOptions,
  ): Promise<WireEvent[]> {
    return requestJson(endpoints.subagentEvents(conversationId, callId), subagentEventsSchema, options);
  },

  async createTask(body: CreateTaskRequest, options?: RequestOptions): Promise<CreateTaskResponse> {
    const raw = await requestMutation<unknown>(endpoints.tasks, body, options);
    return parsePayload(raw, createTaskResponseSchema, 200);
  },

  stopTask(taskId: string, options?: RequestOptions): Promise<void> {
    return requestNoContent(endpoints.taskStop(taskId), options);
  },
};

/** True when an error should be retried by the user (or automatically). */
export function isRetryableApiError(error: unknown): boolean {
  return error instanceof ApiError ? error.retryable : false;
}

/** Human-readable message for any thrown error. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong.';
}
