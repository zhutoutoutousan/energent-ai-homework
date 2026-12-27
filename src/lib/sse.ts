/**
 * Incremental Server-Sent Events parser (WHATWG event-stream grammar subset).
 *
 * Feed it decoded text chunks as they arrive from fetch/ReadableStream; it returns
 * complete events and buffers partial lines/events between calls. Pure and
 * framework-agnostic so it can be property-tested with arbitrary chunk splits.
 */
export interface SseEvent {
  /** Event type from the `event:` field; `message` when omitted. */
  event: string;
  /** Data payload: multiple `data:` lines joined with `\n`. */
  data: string;
  /** Last event id seen (persists across events, SSE semantics). */
  id: string | undefined;
  /** Reconnection time hint in ms from a `retry:` field, if present on this event. */
  retry: number | undefined;
}

export class SseParser {
  private buffer = '';
  private dataLines: string[] = [];
  private eventType: string | undefined;
  private lastEventId: string | undefined;
  private retryMs: number | undefined;
  private sawData = false;
  private lastWasCr = false;

  feed(chunk: string): SseEvent[] {
    if (chunk.length === 0) return [];
    const events: SseEvent[] = [];
    let text = chunk;
    // A chunk boundary can split CRLF; remember a trailing CR and swallow a leading LF.
    if (this.lastWasCr && text.startsWith('\n')) text = text.slice(1);
    this.lastWasCr = false;
    this.buffer += text;
    if (this.buffer.endsWith('\r')) {
      this.lastWasCr = true;
    }

    // Normalise CRLF and lone CR to LF.
    const normalized = this.buffer.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    // If the buffer ended with CR we already turned it into LF; drop that so an
    // incomplete line stays buffered if needed.
    const lines = normalized.split('\n');
    const remainder = lines.pop() ?? '';
    this.buffer = remainder;

    for (const line of lines) {
      const event = this.processLine(line);
      if (event) events.push(event);
    }
    return events;
  }

  /** Call at end of stream to flush a trailing event that lacked a blank line. */
  flush(): SseEvent[] {
    const events: SseEvent[] = [];
    // Handle a leftover final line (no newline at EOF).
    if (this.buffer.length > 0) {
      const leftover = this.buffer.replace(/\r/g, '');
      this.buffer = '';
      const event = this.processLine(leftover);
      if (event) events.push(event);
    }
    const finalEvent = this.dispatch();
    if (finalEvent) events.push(finalEvent);
    return events;
  }

  private processLine(rawLine: string): SseEvent | undefined {
    const line = rawLine.startsWith('\uFEFF') ? rawLine.slice(1) : rawLine;
    if (line === '') {
      return this.dispatch();
    }
    if (line.startsWith(':')) {
      return undefined; // comment / keep-alive
    }
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);

    switch (field) {
      case 'event':
        this.eventType = value;
        break;
      case 'data':
        this.dataLines.push(value);
        this.sawData = true;
        break;
      case 'id':
        if (!value.includes('\u0000')) this.lastEventId = value;
        break;
      case 'retry':
        if (/^\d+$/.test(value)) this.retryMs = Number(value);
        break;
      default:
        break; // unknown fields are ignored per spec
    }
    return undefined;
  }

  private dispatch(): SseEvent | undefined {
    if (!this.sawData) {
      // A blank line without data resets pending event type; keep lastEventId.
      this.eventType = undefined;
      this.retryMs = undefined;
      return undefined;
    }
    const event: SseEvent = {
      event: this.eventType && this.eventType.length > 0 ? this.eventType : 'message',
      data: this.dataLines.join('\n'),
      id: this.lastEventId,
      retry: this.retryMs,
    };
    this.dataLines = [];
    this.eventType = undefined;
    this.retryMs = undefined;
    this.sawData = false;
    return event;
  }
}

/** Parses a complete SSE text payload (convenience for tests and snapshots). */
export function parseSse(text: string): SseEvent[] {
  const parser = new SseParser();
  return [...parser.feed(text), ...parser.flush()];
}

/** Serialises one SSE frame (used by the mock backend). */
export function encodeSseFrame(frame: { id?: number | string; event?: string; data: string }): string {
  let out = '';
  if (frame.id !== undefined) out += `id: ${String(frame.id)}\n`;
  if (frame.event !== undefined) out += `event: ${frame.event}\n`;
  for (const line of frame.data.split('\n')) {
    out += `data: ${line}\n`;
  }
  return `${out}\n`;
}
