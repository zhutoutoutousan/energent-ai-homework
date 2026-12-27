import {
  streamErrorSchema,
  taskEndedSchema,
  textDeltaSchema,
  wireEventSchema,
  type WireEvent,
} from '../../api/types';
import type { SseEvent } from '../../lib/sse';

/* ---------------------------------------------------------------------------
 * Decodes the official SSE stream payloads (ground truth §8):
 *   - `text_delta` { message_id, delta }
 *   - `error`      { code, message, retryable }
 *   - `task_ended` {}
 *   - every other payload is a flat wire Event
 * Frames without a numeric SSE `id` or with invalid JSON are dropped.
 * ------------------------------------------------------------------------- */

export type StreamEvent =
  | { type: 'text_delta'; message_id: string; delta: string }
  | { type: 'error'; code: string | undefined; message: string; retryable: boolean | undefined }
  | { type: 'task_ended' }
  | { type: 'wire'; event: WireEvent };

export interface StreamFrame {
  /** Numeric SSE `id:` assigned by the server (1-based, strictly increasing on the wire). */
  id: number;
  event: StreamEvent;
}

/** Decodes a parsed JSON payload into a StreamEvent; null when unrecognised. */
export function decodeStreamEvent(payload: unknown): StreamEvent | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const type = (payload as { type?: unknown }).type;
  if (type === 'text_delta') {
    const parsed = textDeltaSchema.safeParse(payload);
    if (!parsed.success) return null;
    return { type: 'text_delta', message_id: parsed.data.message_id, delta: parsed.data.delta };
  }
  if (type === 'error') {
    const parsed = streamErrorSchema.safeParse(payload);
    if (!parsed.success) return null;
    return { type: 'error', code: parsed.data.code, message: parsed.data.message, retryable: parsed.data.retryable };
  }
  if (type === 'task_ended') {
    return taskEndedSchema.safeParse(payload).success ? { type: 'task_ended' } : null;
  }
  const wire = wireEventSchema.safeParse(payload);
  if (!wire.success) return null;
  return { type: 'wire', event: wire.data };
}

export function parseFrameId(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** Decodes one parsed SSE event (`id:` + `data:`) into a frame. */
export function decodeSseFrame(frame: SseEvent): StreamFrame | null {
  const id = parseFrameId(frame.id);
  if (id === null) return null;
  let payload: unknown;
  try {
    payload = JSON.parse(frame.data) as unknown;
  } catch {
    return null;
  }
  const event = decodeStreamEvent(payload);
  if (!event) return null;
  return { id, event };
}
