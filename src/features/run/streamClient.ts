import { ApiError } from '../../api/client';
import { apiUrl, endpoints } from '../../api/endpoints';
import { SseParser, type SseEvent } from '../../lib/sse';
import { decodeSseFrame, type StreamFrame } from './frameCodec';

/* ---------------------------------------------------------------------------
 * SSE transport for `GET api/tasks/:id/events`.
 *
 * Resume: the client always reconnects with `last_event_id` = its highest
 * contiguous applied SSE id (query param + Last-Event-ID header). The server's
 * own position can be ahead of what the browser has painted, so the server
 * position is never trusted as the cursor.
 * ------------------------------------------------------------------------- */

export interface StreamTaskOptions {
  lastEventId?: number | null | undefined;
  signal?: AbortSignal | undefined;
  onOpen?: () => void;
  onFrame: (frame: StreamFrame) => void;
  onMalformed?: (info: { id: string | undefined; data: string }) => void;
  fetchImpl?: typeof fetch;
}

async function readDetail(response: Response): Promise<string | undefined> {
  try {
    const text = await response.text();
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && 'detail' in parsed) {
      const detail = parsed.detail;
      if (typeof detail === 'string' && detail.length > 0) return detail;
    }
  } catch {
    /* non-JSON error body */
  }
  return undefined;
}

export async function streamTaskEvents(taskId: string, options: StreamTaskOptions): Promise<void> {
  const fetchFn = options.fetchImpl ?? fetch;
  const cursor = options.lastEventId !== null && options.lastEventId !== undefined && options.lastEventId >= 0
    ? String(options.lastEventId)
    : null;
  const headers: Record<string, string> = { Accept: 'text/event-stream' };
  if (cursor !== null) headers['Last-Event-ID'] = cursor;

  const response = await fetchFn(apiUrl(endpoints.taskEvents(taskId, cursor)), {
    method: 'GET',
    headers,
    cache: 'no-store',
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (!response.ok) {
    const detail = await readDetail(response);
    const status = response.status;
    throw new ApiError(detail ?? `The event stream request failed (${String(status)}).`, {
      code: 'HTTP',
      status,
      retryable: status >= 500 || status === 429 || status === 408,
      detail,
    });
  }
  if (!response.body) {
    throw new ApiError('The server returned an empty event stream.', {
      code: 'INVALID_RESPONSE',
      status: response.status,
      retryable: true,
    });
  }

  options.onOpen?.();

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = new SseParser();
  const deliver = (sse: SseEvent) => {
    const frame = decodeSseFrame(sse);
    if (frame) {
      options.onFrame(frame);
      return;
    }
    if (sse.data.trim().length > 0) options.onMalformed?.({ id: sse.id, data: sse.data });
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      for (const sse of parser.feed(chunk)) deliver(sse);
    }
    const tail = decoder.decode();
    for (const sse of [...parser.feed(tail), ...parser.flush()]) deliver(sse);
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* stream already closed */
    }
  }
}
