import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { ApiError, api, errorMessage, isRetryableApiError } from './client';
import { endpoints } from './endpoints';

type FetchArgs = Parameters<typeof fetch>;
type FetchMock = (...args: FetchArgs) => Promise<Response>;

function stubFetch(impl: FetchMock): Mock<FetchMock> {
  const mock = vi.fn<FetchMock>(impl);
  vi.stubGlobal('fetch', mock);
  return mock;
}

function firstCall(mock: Mock<FetchMock>): { input: FetchArgs[0]; init: FetchArgs[1] } {
  const call = mock.mock.calls[0];
  if (!call) throw new Error('fetch was not called');
  return { input: call[0], init: call[1] };
}

function urlOf(input: FetchArgs[0]): URL {
  if (typeof input === 'string') return new URL(input);
  if (input instanceof URL) return input;
  return new URL(input.url);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function hangingFetch(onAbort: 'reject'): FetchMock {
  return (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) return;
      if (signal.aborted) {
        reject(new Error('aborted'));
        return;
      }
      signal.addEventListener('abort', () => {
        reject(new Error('aborted'));
      });
    });
}

describe('ApiError', () => {
  it('defaults retryable from the error code', () => {
    expect(new ApiError('m', { code: 'NETWORK' }).retryable).toBe(true);
    expect(new ApiError('m', { code: 'TIMEOUT' }).retryable).toBe(true);
    expect(new ApiError('m', { code: 'INVALID_JSON' }).retryable).toBe(true);
    expect(new ApiError('m', { code: 'ABORTED' }).retryable).toBe(false);
    expect(new ApiError('m', { code: 'HTTP' }).retryable).toBe(false);
    expect(new ApiError('m', { code: 'INVALID_RESPONSE' }).retryable).toBe(false);
  });

  it('lets an explicit retryable flag override the default', () => {
    expect(new ApiError('m', { code: 'NETWORK', retryable: false }).retryable).toBe(false);
    expect(new ApiError('m', { code: 'HTTP', retryable: true }).retryable).toBe(true);
  });

  it('exposes code, status, detail and cause', () => {
    const cause = new Error('root cause');
    const error = new ApiError('boom', { code: 'HTTP', status: 404, retryable: false, detail: 'Not found', cause });
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.name).toBe('ApiError');
    expect(error.message).toBe('boom');
    expect(error.code).toBe('HTTP');
    expect(error.status).toBe(404);
    expect(error.detail).toBe('Not found');
    expect(error.cause).toBe(cause);
  });

  it('leaves optional fields undefined when omitted', () => {
    const error = new ApiError('m', { code: 'ABORTED' });
    expect(error.status).toBeUndefined();
    expect(error.detail).toBeUndefined();
    expect(error.cause).toBeUndefined();
  });
});

describe('isRetryableApiError', () => {
  it('reports retryability for ApiError instances only', () => {
    expect(isRetryableApiError(new ApiError('m', { code: 'NETWORK' }))).toBe(true);
    expect(isRetryableApiError(new ApiError('m', { code: 'HTTP', retryable: false }))).toBe(false);
    expect(isRetryableApiError(new Error('plain'))).toBe(false);
    expect(isRetryableApiError({ retryable: true })).toBe(false);
    expect(isRetryableApiError('string')).toBe(false);
    expect(isRetryableApiError(null)).toBe(false);
    expect(isRetryableApiError(undefined)).toBe(false);
  });
});

describe('errorMessage', () => {
  it('returns messages for ApiError and Error and a fallback otherwise', () => {
    expect(errorMessage(new ApiError('api failed', { code: 'HTTP' }))).toBe('api failed');
    expect(errorMessage(new Error('generic'))).toBe('generic');
    expect(errorMessage('string error')).toBe('Something went wrong.');
    expect(errorMessage(42)).toBe('Something went wrong.');
    expect(errorMessage(null)).toBe('Something went wrong.');
    expect(errorMessage({ message: 'fake' })).toBe('Something went wrong.');
  });
});

describe('api request functions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('lists conversations with a GET request and parses the JSON array', async () => {
    const mock = stubFetch(() => Promise.resolve(jsonResponse([{ id: 'conv_1', title: 'Box' }])));
    const result = await api.listConversations();
    expect(result).toEqual([{ id: 'conv_1', title: 'Box' }]);

    const { input, init } = firstCall(mock);
    const url = urlOf(input);
    expect(url.pathname).toBe('/api/conversations');
    expect(init?.method).toBe('GET');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.headers).toEqual({ Accept: 'application/json' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('builds the messages URL with encoded conversation id and query params', async () => {
    const page = {
      events: [{ type: 'user', text: 'hi', message_id: 'm1' }],
      next_cursor: null,
      newer_cursor: null,
      has_more: false,
      has_more_newer: false,
      anchor_message_id: null,
    };
    const mock = stubFetch(() => Promise.resolve(jsonResponse(page)));
    const result = await api.fetchMessages('conv 1/a', { limit: 50, cursor: 'cur-1' });
    expect(result.has_more).toBe(false);
    expect(result.events).toHaveLength(1);

    const url = urlOf(firstCall(mock).input);
    expect(url.pathname).toBe('/api/v1/shared/conv%201%2Fa/messages');
    expect(url.searchParams.get('limit')).toBe('50');
    expect(url.searchParams.get('cursor')).toBe('cur-1');
  });

  it('omits cursor and limit params when not provided or empty', async () => {
    const page = {
      events: [],
      next_cursor: null,
      newer_cursor: null,
      has_more: false,
      has_more_newer: false,
      anchor_message_id: null,
    };
    const mock = stubFetch(() => Promise.resolve(jsonResponse(page)));
    await api.fetchMessages('conv_1', { cursor: null });
    expect(urlOf(firstCall(mock).input).search).toBe('');
    mock.mockClear();
    await api.fetchMessages('conv_1', { cursor: '' });
    expect(urlOf(firstCall(mock).input).search).toBe('');
  });

  it('fetches subagent events with encoded path segments', async () => {
    const mock = stubFetch(() => Promise.resolve(jsonResponse([{ type: 'assistant', text: 'step', message_id: 'm1' }])));
    const events = await api.fetchSubagentEvents('conv/1', 'call 1');
    expect(events[0]?.text).toBe('step');
    const url = urlOf(firstCall(mock).input);
    expect(url.pathname).toBe('/api/v1/shared/conv%2F1/subagents/call%201/messages');
  });

  it('creates a task with a JSON POST body and validates the response', async () => {
    const mock = stubFetch(() => Promise.resolve(jsonResponse({ task_id: 'task_9' })));
    const result = await api.createTask({ conversation_id: 'conv_1', scenario: 'happy' });
    expect(result).toEqual({ task_id: 'task_9' });

    const { input, init } = firstCall(mock);
    const url = urlOf(input);
    expect(url.pathname).toBe('/api/tasks');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({ Accept: 'application/json', 'Content-Type': 'application/json' });
    expect(init?.body).toBe(JSON.stringify({ conversation_id: 'conv_1', scenario: 'happy' }));
  });

  it('rejects a task response with a schema mismatch as INVALID_RESPONSE', async () => {
    stubFetch(() => Promise.resolve(jsonResponse({ task_id: '' })));
    await expect(api.createTask({})).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      retryable: false,
      status: 200,
    });
  });

  it('rejects a malformed JSON body on createTask as INVALID_JSON', async () => {
    stubFetch(() => Promise.resolve(new Response('not-json', { status: 200 })));
    await expect(api.createTask({})).rejects.toMatchObject({
      code: 'INVALID_JSON',
      retryable: true,
      status: 200,
      message: 'The server returned malformed JSON.',
    });
  });

  it('stops a task with a bodyless POST and accepts 204 No Content', async () => {
    const mock = stubFetch(() => Promise.resolve(new Response(null, { status: 204 })));
    await expect(api.stopTask('task/1')).resolves.toBeUndefined();
    const { input, init } = firstCall(mock);
    const url = urlOf(input);
    expect(url.pathname).toBe('/api/tasks/task%2F1/stop');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{}');
  });

  it('maps a 404 JSON detail to an HTTP ApiError with the detail as message', async () => {
    stubFetch(() => Promise.resolve(jsonResponse({ detail: 'Conversation not found' }, 404)));
    const error: unknown = await api.listConversations().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) {
      expect(error.code).toBe('HTTP');
      expect(error.status).toBe(404);
      expect(error.retryable).toBe(false);
      expect(error.detail).toBe('Conversation not found');
      expect(error.message).toBe('Conversation not found');
    }
  });

  it('marks 5xx, 429 and 408 responses retryable with a fallback message when no detail exists', async () => {
    for (const status of [500, 502, 503, 429, 408]) {
      stubFetch(() => Promise.resolve(new Response('', { status })));
      const error: unknown = await api.listConversations().catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(ApiError);
      if (error instanceof ApiError) {
        expect(error.code).toBe('HTTP');
        expect(error.status).toBe(status);
        expect(error.retryable).toBe(true);
        expect(error.detail).toBeUndefined();
        expect(error.message).toBe(`The server responded with ${String(status)}.`);
      }
      vi.unstubAllGlobals();
    }
  });

  it('keeps 4xx other than 429/408 non-retryable', async () => {
    for (const status of [400, 401, 403, 404, 422]) {
      stubFetch(() => Promise.resolve(jsonResponse({ detail: `bad ${String(status)}` }, status)));
      const error: unknown = await api.listConversations().catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(ApiError);
      if (error instanceof ApiError) {
        expect(error.code).toBe('HTTP');
        expect(error.retryable).toBe(false);
        expect(error.message).toBe(`bad ${String(status)}`);
      }
      vi.unstubAllGlobals();
    }
  });

  it('falls back to the status message for non-JSON or malformed detail bodies', async () => {
    stubFetch(() => Promise.resolve(new Response('<html>oops</html>', { status: 404 })));
    await expect(api.listConversations()).rejects.toMatchObject({
      code: 'HTTP',
      status: 404,
      detail: undefined,
      message: 'The server responded with 404.',
    });
    vi.unstubAllGlobals();

    stubFetch(() => Promise.resolve(jsonResponse({ detail: 123 }, 404)));
    await expect(api.listConversations()).rejects.toMatchObject({
      code: 'HTTP',
      message: 'The server responded with 404.',
    });
    vi.unstubAllGlobals();

    stubFetch(() => Promise.resolve(jsonResponse({ detail: '' }, 404)));
    await expect(api.listConversations()).rejects.toMatchObject({
      code: 'HTTP',
      message: 'The server responded with 404.',
    });
  });

  it('maps malformed JSON on a 200 response to INVALID_JSON', async () => {
    stubFetch(() => Promise.resolve(new Response('{broken', { status: 200 })));
    const error: unknown = await api.listConversations().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) {
      expect(error.code).toBe('INVALID_JSON');
      expect(error.retryable).toBe(true);
      expect(error.status).toBe(200);
      expect(error.message).toBe('The server returned malformed JSON.');
      expect(error.cause).toBeInstanceOf(Error);
    }
  });

  it('maps schema mismatches to a non-retryable INVALID_RESPONSE with the issue path', async () => {
    stubFetch(() => Promise.resolve(jsonResponse({ events: 'nope' }, 200)));
    const error: unknown = await api.fetchMessages('conv_1').catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) {
      expect(error.code).toBe('INVALID_RESPONSE');
      expect(error.retryable).toBe(false);
      expect(error.status).toBe(200);
      expect(error.message).toContain('Unexpected response shape');
      expect(error.message).toContain('events');
    }

    stubFetch(() => Promise.resolve(jsonResponse({ not: 'an array' }, 200)));
    await expect(api.listConversations()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('wraps fetch network failures in a retryable NETWORK ApiError', async () => {
    const cause = new TypeError('Failed to fetch');
    stubFetch(() => Promise.reject(cause));
    const error: unknown = await api.listConversations().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) {
      expect(error.code).toBe('NETWORK');
      expect(error.retryable).toBe(true);
      expect(error.status).toBeUndefined();
      expect(error.cause).toBe(cause);
      expect(error.message).toContain('Network error');
    }
  });

  it('times out hung requests via fake timers and marks them TIMEOUT', async () => {
    vi.useFakeTimers();
    stubFetch(hangingFetch('reject'));
    const promise = api.listConversations({ timeoutMs: 250 });
    const assertion = expect(promise).rejects.toMatchObject({
      code: 'TIMEOUT',
      retryable: true,
      message: 'The request timed out.',
    });
    await vi.advanceTimersByTimeAsync(250);
    await assertion;
  });

  it('does not time out when the request finishes before the timeout', async () => {
    vi.useFakeTimers();
    stubFetch(() => Promise.resolve(jsonResponse([])));
    const result = await api.listConversations({ timeoutMs: 250 });
    expect(result).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('maps external aborts to a non-retryable ABORTED ApiError', async () => {
    const controller = new AbortController();
    stubFetch(hangingFetch('reject'));
    const promise = api.listConversations({ signal: controller.signal });
    controller.abort();
    await expect(promise).rejects.toMatchObject({
      code: 'ABORTED',
      retryable: false,
      message: 'The request was cancelled.',
    });
  });

  it('handles an already-aborted signal before fetching', async () => {
    const controller = new AbortController();
    controller.abort();
    const mock = stubFetch(hangingFetch('reject'));
    await expect(api.listConversations({ signal: controller.signal })).rejects.toMatchObject({
      code: 'ABORTED',
      retryable: false,
    });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('passes the abort signal to fetch and clears the timeout afterwards', async () => {
    vi.useFakeTimers();
    stubFetch(() => Promise.resolve(jsonResponse([])));
    await api.listConversations({ timeoutMs: 5000 });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('endpoints helpers', () => {
  it('builds message, subagent, stop and event paths', () => {
    expect(endpoints.sharedMessages('c1')).toBe('v1/shared/c1/messages');
    expect(endpoints.sharedMessages('c1', { limit: 100 })).toBe('v1/shared/c1/messages?limit=100');
    expect(endpoints.sharedMessages('c1', { cursor: 'abc' })).toBe('v1/shared/c1/messages?cursor=abc');
    expect(endpoints.subagentEvents('c1', 'call_1')).toBe('v1/shared/c1/subagents/call_1/messages');
    expect(endpoints.taskStop('t1')).toBe('tasks/t1/stop');
    expect(endpoints.taskEvents('t1')).toBe('tasks/t1/events');
    expect(endpoints.taskEvents('t1', '0')).toBe('tasks/t1/events?last_event_id=0');
  });
});
