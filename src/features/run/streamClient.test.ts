import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { apiUrl, endpoints } from '../../api/endpoints';
import { encodeSseFrame } from '../../lib/sse';
import type { StreamFrame } from './frameCodec';
import { streamTaskEvents } from './streamClient';

const encoder = new TextEncoder();

function frameText(id: number | string | undefined, payload: unknown): string {
  return encodeSseFrame({
    ...(id !== undefined ? { id } : {}),
    data: JSON.stringify(payload),
  });
}

function bytesStream(chunks: readonly Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

function streamingResponse(chunks: readonly (string | Uint8Array)[], status = 200): Response {
  const encoded = chunks.map((chunk) => (typeof chunk === 'string' ? encoder.encode(chunk) : chunk));
  const body = bytesStream(encoded);
  return {
    ok: status >= 200 && status < 300,
    status,
    body,
    text: () => Promise.resolve(''),
  } as unknown as Response;
}

function errorResponse(status: number, body: string): Response {
  return {
    ok: false,
    status,
    body: null,
    text: () => Promise.resolve(body),
  } as unknown as Response;
}

function emptyBodyResponse(status: number): Response {
  return {
    ok: true,
    status,
    body: null,
    text: () => Promise.resolve(''),
  } as unknown as Response;
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

function fakeFetch(response: Response): { fetchImpl: typeof fetch; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const mock = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    calls.push({ url: urlOf(input), init });
    return Promise.resolve(response);
  };
  return { fetchImpl: mock, calls };
}

async function rejection(promise: Promise<void>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected promise to reject');
}

async function apiError(promise: Promise<void>): Promise<ApiError> {
  const error = await rejection(promise);
  if (!(error instanceof ApiError)) throw new Error(`Expected ApiError, got ${String(error)}`);
  return error;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('streamTaskEvents request construction', () => {
  it('sends GET with SSE headers, cache no-store and cursor in query and Last-Event-ID', async () => {
    const { fetchImpl, calls } = fakeFetch(streamingResponse([]));
    await streamTaskEvents('task_1', { fetchImpl, lastEventId: 7, onFrame: vi.fn() });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(apiUrl(endpoints.taskEvents('task_1', '7')));
    expect(calls[0]?.init?.method).toBe('GET');
    expect(calls[0]?.init?.cache).toBe('no-store');
    expect(calls[0]?.init?.headers).toEqual({ Accept: 'text/event-stream', 'Last-Event-ID': '7' });
    expect(calls[0]?.init?.signal).toBeUndefined();
  });

  it('includes cursor 0 in both query and header', async () => {
    const { fetchImpl, calls } = fakeFetch(streamingResponse([]));
    await streamTaskEvents('task_1', { fetchImpl, lastEventId: 0, onFrame: vi.fn() });
    const url = new URL(calls[0]?.url ?? '');
    expect(url.pathname.endsWith('/api/tasks/task_1/events')).toBe(true);
    expect(url.searchParams.get('last_event_id')).toBe('0');
    expect(calls[0]?.init?.headers).toEqual({ Accept: 'text/event-stream', 'Last-Event-ID': '0' });
  });

  it('omits the cursor when lastEventId is null, undefined or negative', async () => {
    for (const lastEventId of [null, undefined, -1, -100]) {
      const { fetchImpl, calls } = fakeFetch(streamingResponse([]));
      await streamTaskEvents(
        'task_1',
        lastEventId === undefined
          ? { fetchImpl, onFrame: vi.fn() }
          : { fetchImpl, lastEventId, onFrame: vi.fn() },
      );
      const url = new URL(calls[0]?.url ?? '');
      expect(url.searchParams.has('last_event_id')).toBe(false);
      expect(calls[0]?.init?.headers).toEqual({ Accept: 'text/event-stream' });
    }
    const omitted = fakeFetch(streamingResponse([]));
    await streamTaskEvents('task_1', { fetchImpl: omitted.fetchImpl, onFrame: vi.fn() });
    expect(new URL(omitted.calls[0]?.url ?? '').searchParams.has('last_event_id')).toBe(false);
  });

  it('encodes the task id in the path', async () => {
    const { fetchImpl, calls } = fakeFetch(streamingResponse([]));
    await streamTaskEvents('a/b c', { fetchImpl, onFrame: vi.fn() });
    const url = new URL(calls[0]?.url ?? '');
    expect(url.pathname.endsWith('/api/tasks/a%2Fb%20c/events')).toBe(true);
  });

  it('forwards the abort signal untouched', async () => {
    const controller = new AbortController();
    const { fetchImpl, calls } = fakeFetch(streamingResponse([]));
    await streamTaskEvents('task_1', { fetchImpl, signal: controller.signal, onFrame: vi.fn() });
    expect(calls[0]?.init?.signal).toBe(controller.signal);
  });

  it('falls back to the global fetch when fetchImpl is omitted', async () => {
    const frames: StreamFrame[] = [];
    const fetchMock = vi.fn(() => Promise.resolve(streamingResponse([frameText(1, { type: 'task_ended' })])));
    vi.stubGlobal('fetch', fetchMock);
    await streamTaskEvents('task_1', { onFrame: (frame) => frames.push(frame) });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(frames).toEqual([{ id: 1, event: { type: 'task_ended' } }]);
  });
});

describe('streamTaskEvents decoding', () => {
  it('calls onOpen before delivering decoded wire, text_delta, error and task_ended frames', async () => {
    const order: string[] = [];
    const frames: StreamFrame[] = [];
    const body = [
      frameText(1, { type: 'thinking', text: 'hmm', message_id: 'm1' }),
      frameText(2, { type: 'text_delta', message_id: 'm1', delta: 'Hi' }),
      frameText(3, { type: 'error', code: 'rate_limit', message: 'slow down', retryable: false }),
      frameText(4, { type: 'task_ended' }),
    ].join('');
    const { fetchImpl } = fakeFetch(streamingResponse([body]));
    await streamTaskEvents('task_1', {
      fetchImpl,
      onOpen: () => order.push('open'),
      onFrame: (frame) => {
        order.push(`frame:${String(frame.id)}`);
        frames.push(frame);
      },
    });
    expect(order).toEqual(['open', 'frame:1', 'frame:2', 'frame:3', 'frame:4']);
    expect(frames[0]).toMatchObject({
      id: 1,
      event: { type: 'wire', event: { type: 'thinking', text: 'hmm', message_id: 'm1' } },
    });
    expect(frames[1]).toEqual({ id: 2, event: { type: 'text_delta', message_id: 'm1', delta: 'Hi' } });
    expect(frames[2]).toEqual({
      id: 3,
      event: { type: 'error', code: 'rate_limit', message: 'slow down', retryable: false },
    });
    expect(frames[3]).toEqual({ id: 4, event: { type: 'task_ended' } });
  });

  it('decodes frames split one byte at a time including multibyte UTF-8 characters', async () => {
    const text =
      frameText(1, { type: 'thinking', text: 'héllo 🚀 wörld', message_id: 'm1' }) +
      frameText(2, { type: 'text_delta', message_id: 'm1', delta: '✓ done' });
    const bytes = encoder.encode(text);
    const singleByteChunks = Array.from(bytes, (byte) => Uint8Array.of(byte));
    const frames: StreamFrame[] = [];
    const { fetchImpl } = fakeFetch(streamingResponse(singleByteChunks));
    await streamTaskEvents('task_1', { fetchImpl, onFrame: (frame) => frames.push(frame) });
    expect(frames).toHaveLength(2);
    expect(frames[0]).toMatchObject({
      id: 1,
      event: { type: 'wire', event: { type: 'thinking', text: 'héllo 🚀 wörld' } },
    });
    expect(frames[1]).toEqual({ id: 2, event: { type: 'text_delta', message_id: 'm1', delta: '✓ done' } });
  });

  it('handles CRLF line endings split across chunks', async () => {
    const text = 'id: 1\r\ndata: {"type":"task_ended"}\r\n\r\n';
    const chunks = text.split('').map((char) => char);
    const frames: StreamFrame[] = [];
    const { fetchImpl } = fakeFetch(streamingResponse(chunks));
    await streamTaskEvents('task_1', { fetchImpl, onFrame: (frame) => frames.push(frame) });
    expect(frames).toEqual([{ id: 1, event: { type: 'task_ended' } }]);
  });

  it('flushes a trailing frame that lacks a terminating blank line', async () => {
    for (const chunks of [
      ['id: 9\ndata: {"type":"task_ended"}'],
      ['id: 9\ndata: {"type":"task_ended"}\n'],
      ['id: 8\ndata: {"type":"task_ended"}\n\n', 'id: 10\ndata: {"type":"task_ended"}\n'],
    ]) {
      const frames: StreamFrame[] = [];
      const { fetchImpl } = fakeFetch(streamingResponse(chunks));
      await streamTaskEvents('task_1', { fetchImpl, onFrame: (frame) => frames.push(frame) });
      expect(frames.map((frame) => frame.id)).toEqual(
        chunks.length === 1 ? [9] : [8, 10],
      );
    }
  });

  it('lets frames without an id inherit the last event id (SSE semantics)', async () => {
    const frames: StreamFrame[] = [];
    const body = [
      'id: 7\ndata: {"type":"task_ended"}\n\n',
      'data: {"type":"text_delta","message_id":"m1","delta":"x"}\n\n',
    ].join('');
    const { fetchImpl } = fakeFetch(streamingResponse([body]));
    await streamTaskEvents('task_1', { fetchImpl, onFrame: (frame) => frames.push(frame) });
    expect(frames.map((frame) => frame.id)).toEqual([7, 7]);
  });

  it('joins multi-line data fields before JSON parsing', async () => {
    const frames: StreamFrame[] = [];
    const { fetchImpl } = fakeFetch(
      streamingResponse(['id: 5\ndata: {"type":"task_ended",\ndata: "extra":1}\n\n']),
    );
    await streamTaskEvents('task_1', { fetchImpl, onFrame: (frame) => frames.push(frame) });
    expect(frames).toEqual([{ id: 5, event: { type: 'task_ended' } }]);
  });

  it('reports malformed frames through onMalformed', async () => {
    const malformed: { id: string | undefined; data: string }[] = [];
    const frames: StreamFrame[] = [];
    const body = [
      'data: {"type":"task_ended"}\n\n',
      'id: 1\ndata: not-json\n\n',
      'id: abc\ndata: {"type":"task_ended"}\n\n',
      'id: 2\ndata: {"type":"text_delta","message_id":"m1"}\n\n',
      'id: 3\ndata: {"type":"error"}\n\n',
      'id: 4\ndata:   \n\n',
      frameText(5, { type: 'task_ended' }),
    ].join('');
    const { fetchImpl } = fakeFetch(streamingResponse([body]));
    await streamTaskEvents('task_1', {
      fetchImpl,
      onFrame: (frame) => frames.push(frame),
      onMalformed: (info) => malformed.push(info),
    });
    expect(frames).toEqual([{ id: 5, event: { type: 'task_ended' } }]);
    expect(malformed).toEqual([
      { id: undefined, data: '{"type":"task_ended"}' },
      { id: '1', data: 'not-json' },
      { id: 'abc', data: '{"type":"task_ended"}' },
      { id: '2', data: '{"type":"text_delta","message_id":"m1"}' },
      { id: '3', data: '{"type":"error"}' },
    ]);
  });

  it('does not throw when onMalformed is omitted', async () => {
    const frames: StreamFrame[] = [];
    const { fetchImpl } = fakeFetch(
      streamingResponse(['id: 1\ndata: broken\n\n', frameText(2, { type: 'task_ended' })]),
    );
    await expect(streamTaskEvents('task_1', { fetchImpl, onFrame: (frame) => frames.push(frame) })).resolves.toBeUndefined();
    expect(frames.map((frame) => frame.id)).toEqual([2]);
  });

  it('reads from a custom reader and cancels it when the stream completes', async () => {
    const frames: StreamFrame[] = [];
    const cancel = vi.fn(() => Promise.resolve());
    let reads = 0;
    const read = (): Promise<{ done: boolean; value: Uint8Array | undefined }> => {
      reads += 1;
      if (reads === 1) {
        return Promise.resolve({ done: false, value: encoder.encode(frameText(1, { type: 'task_ended' })) });
      }
      return Promise.resolve({ done: true, value: undefined });
    };
    const body = { getReader: () => ({ read, cancel }) } as unknown as ReadableStream<Uint8Array>;
    const response = { ok: true, status: 200, body, text: () => Promise.resolve('') } as unknown as Response;
    const { fetchImpl } = fakeFetch(response);
    await streamTaskEvents('task_1', { fetchImpl, onFrame: (frame) => frames.push(frame) });
    expect(frames).toEqual([{ id: 1, event: { type: 'task_ended' } }]);
    expect(reads).toBe(2);
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});

describe('streamTaskEvents error handling', () => {
  it('throws HTTP ApiError for non-ok responses using the JSON detail', async () => {
    const onOpen = vi.fn();
    const { fetchImpl } = fakeFetch(errorResponse(404, '{"detail":"Task not found"}'));
    const error = await apiError(streamTaskEvents('task_1', { fetchImpl, onFrame: vi.fn(), onOpen }));
    expect(error.code).toBe('HTTP');
    expect(error.status).toBe(404);
    expect(error.retryable).toBe(false);
    expect(error.detail).toBe('Task not found');
    expect(error.message).toBe('Task not found');
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('falls back to a status message when the error body has no detail', async () => {
    const cases: { status: number; body: string; retryable: boolean }[] = [
      { status: 500, body: '', retryable: true },
      { status: 503, body: 'gateway down', retryable: true },
      { status: 429, body: '{"detail":""}', retryable: true },
      { status: 408, body: '{}', retryable: true },
      { status: 400, body: '[1,2,3]', retryable: false },
    ];
    for (const { status, body, retryable } of cases) {
      const { fetchImpl } = fakeFetch(errorResponse(status, body));
      const error = await apiError(streamTaskEvents('task_1', { fetchImpl, onFrame: vi.fn() }));
      expect(error.code).toBe('HTTP');
      expect(error.status).toBe(status);
      expect(error.retryable).toBe(retryable);
      expect(error.detail).toBeUndefined();
      expect(error.message).toBe(`The event stream request failed (${String(status)}).`);
    }
  });

  it('throws INVALID_RESPONSE when the ok response has no body', async () => {
    const onOpen = vi.fn();
    const { fetchImpl } = fakeFetch(emptyBodyResponse(200));
    const error = await apiError(streamTaskEvents('task_1', { fetchImpl, onFrame: vi.fn(), onOpen }));
    expect(error.code).toBe('INVALID_RESPONSE');
    expect(error.status).toBe(200);
    expect(error.retryable).toBe(true);
    expect(error.message).toBe('The server returned an empty event stream.');
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('propagates a fetch network rejection unchanged (not wrapped in ApiError)', async () => {
    const networkError = new Error('network down');
    const mock = (): Promise<Response> => Promise.reject(networkError);
    const fetchImpl = mock as unknown as typeof fetch;
    const onOpen = vi.fn();
    const observed = await rejection(streamTaskEvents('task_1', { fetchImpl, onFrame: vi.fn(), onOpen }));
    expect(observed).toBe(networkError);
    expect(observed).not.toBeInstanceOf(ApiError);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('rejects with the abort reason when the signal aborts during fetch', async () => {
    const controller = new AbortController();
    const abortError = Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
    let observedSignal: AbortSignal | null | undefined;
    const mock = (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      observedSignal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => {
            reject(abortError);
          },
          { once: true },
        );
      });
    };
    const fetchImpl = mock as unknown as typeof fetch;
    const pending = streamTaskEvents('task_1', { fetchImpl, signal: controller.signal, onFrame: vi.fn() });
    expect(observedSignal).toBe(controller.signal);
    controller.abort();
    const observed = await rejection(pending);
    expect(observed).toBe(abortError);
    expect(observed).toMatchObject({ name: 'AbortError' });
  });

  it('propagates a mid-stream reader error after delivering earlier frames', async () => {
    const streamError = new Error('stream boom');
    const frames: StreamFrame[] = [];
    let step = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (step === 0) {
          step = 1;
          controller.enqueue(encoder.encode(frameText(1, { type: 'task_ended' })));
          return;
        }
        controller.error(streamError);
      },
    });
    const response = { ok: true, status: 200, body, text: () => Promise.resolve('') } as unknown as Response;
    const { fetchImpl } = fakeFetch(response);
    const observed = await rejection(streamTaskEvents('task_1', { fetchImpl, onFrame: (frame) => frames.push(frame) }));
    expect(observed).toBe(streamError);
    expect(frames).toEqual([{ id: 1, event: { type: 'task_ended' } }]);
  });

  it('ignores a rejected reader.cancel during cleanup', async () => {
    const frames: StreamFrame[] = [];
    const cancel = vi.fn(() => Promise.reject(new Error('already closed')));
    const read = (): Promise<{ done: boolean; value: Uint8Array | undefined }> =>
      Promise.resolve({ done: true, value: undefined });
    const body = { getReader: () => ({ read, cancel }) } as unknown as ReadableStream<Uint8Array>;
    const response = { ok: true, status: 200, body, text: () => Promise.resolve('') } as unknown as Response;
    const { fetchImpl } = fakeFetch(response);
    await expect(
      streamTaskEvents('task_1', { fetchImpl, onFrame: (frame) => frames.push(frame) }),
    ).resolves.toBeUndefined();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(frames).toEqual([]);
  });
});
