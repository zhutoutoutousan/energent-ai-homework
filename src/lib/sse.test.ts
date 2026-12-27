import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SseParser, encodeSseFrame, parseSse, type SseEvent } from './sse';

function feedChunks(chunks: readonly string[]): SseEvent[] {
  const parser = new SseParser();
  const events: SseEvent[] = [];
  for (const chunk of chunks) events.push(...parser.feed(chunk));
  events.push(...parser.flush());
  return events;
}

function splitAt(text: string, positions: readonly number[]): string[] {
  const sorted = [...new Set(positions)].filter((pos) => pos > 0 && pos < text.length).sort((a, b) => a - b);
  const chunks: string[] = [];
  let last = 0;
  for (const pos of sorted) {
    if (pos <= last) continue;
    chunks.push(text.slice(last, pos));
    last = pos;
  }
  chunks.push(text.slice(last));
  return chunks;
}

function message(data: string, overrides: Partial<SseEvent> = {}): SseEvent {
  return { event: 'message', data, id: undefined, retry: undefined, ...overrides };
}

const SAFE_LINE = fc.stringMatching(/^[A-Za-z0-9 _.,:;!?=+-]*$/);
const FRAME_ARB = fc.record({
  id: fc.integer({ min: 1, max: 1_000_000 }),
  event: fc.option(fc.constantFrom('message', 'custom', 'ping', 'update'), { nil: undefined }),
  data: fc.array(SAFE_LINE, { minLength: 1, maxLength: 3 }).map((lines) => lines.join('\n')),
});

describe('SseParser', () => {
  it('parses a single data line and emits the default message event', () => {
    expect(parseSse('data: hello\n\n')).toEqual([message('hello')]);
  });

  it('joins multiple data lines with newlines', () => {
    expect(parseSse('data: line 1\ndata: line 2\ndata: line 3\n\n')).toEqual([message('line 1\nline 2\nline 3')]);
  });

  it('parses multiple events from a single chunk', () => {
    const events = parseSse('data: one\n\ndata: two\n\n');
    expect(events.map((event) => event.data)).toEqual(['one', 'two']);
  });

  it('ignores comment / keep-alive lines', () => {
    expect(parseSse(': keep-alive\n\ndata: real\n\n')).toEqual([message('real')]);
    expect(parseSse(': comment\n: another\n')).toEqual([]);
  });

  it('reads custom event names and defaults empty/missing names to message', () => {
    expect(parseSse('event: custom\ndata: x\n\n')[0]?.event).toBe('custom');
    expect(parseSse('event:\ndata: x\n\n')[0]?.event).toBe('message');
  });

  it('persists the last event id across subsequent events', () => {
    const events = parseSse('id: 7\ndata: first\n\ndata: second\n\nid: 8\ndata: third\n\n');
    expect(events.map((event) => event.id)).toEqual(['7', '7', '8']);
  });

  it('accepts an empty id field and ignores ids containing NUL', () => {
    expect(parseSse('id:\ndata: x\n\n')[0]?.id).toBe('');
    const events = parseSse('id: 4\ndata: a\n\nid: bad\u0000id\ndata: b\n\n');
    expect(events.map((event) => event.id)).toEqual(['4', '4']);
  });

  it('reads numeric retry fields and ignores non-numeric ones', () => {
    expect(parseSse('retry: 1500\ndata: x\n\n')[0]).toMatchObject({ retry: 1500 });
    expect(parseSse('retry: abc\ndata: x\n\n')[0]?.retry).toBeUndefined();
    expect(parseSse('retry: -5\ndata: x\n\n')[0]?.retry).toBeUndefined();
    expect(parseSse('retry: 1.5\ndata: x\n\n')[0]?.retry).toBeUndefined();
  });

  it('resets retry and event type on an event dispatch', () => {
    const events = parseSse('retry: 500\nevent: custom\ndata: one\n\ndata: two\n\n');
    expect(events[0]).toEqual(message('one', { event: 'custom', retry: 500 }));
    expect(events[1]).toEqual(message('two'));
  });

  it('resets pending event type and retry on a blank line without data', () => {
    const events = parseSse('retry: 500\nevent: custom\n\ndata: two\n\n');
    expect(events).toEqual([message('two')]);
  });

  it('treats a field without a colon as an empty value', () => {
    expect(parseSse('data\n\n')).toEqual([message('')]);
    expect(parseSse('id\nid: 9\ndata: x\n\n')[0]?.id).toBe('9');
    expect(parseSse('retry\ndata: x\n\n')[0]?.retry).toBeUndefined();
  });

  it('strips exactly one leading space after the colon', () => {
    expect(parseSse('data:  two spaces\n\n')[0]?.data).toBe(' two spaces');
    expect(parseSse('data:no-space\n\n')[0]?.data).toBe('no-space');
  });

  it('ignores unknown fields', () => {
    expect(parseSse('foo: bar\ndata: x\n\n')).toEqual([message('x')]);
  });

  it('strips a leading BOM from a line', () => {
    expect(parseSse('\uFEFFdata: x\n\n')).toEqual([message('x')]);
  });

  it('produces empty-data events for bare data fields', () => {
    expect(parseSse('data:\n\n')).toEqual([message('')]);
    expect(parseSse('data: a\ndata:\n\n')).toEqual([message('a\n')]);
  });

  it('normalises CRLF, lone CR and LF line endings equally', () => {
    const lf = parseSse('id: 1\nevent: x\ndata: a\ndata: b\n\n');
    const crlf = parseSse('id: 1\r\nevent: x\r\ndata: a\r\ndata: b\r\n\r\n');
    const cr = parseSse('id: 1\revent: x\rdata: a\rdata: b\r\r');
    expect(crlf).toEqual(lf);
    expect(cr).toEqual(lf);
  });

  it('buffers an incomplete trailing event until more input arrives', () => {
    const parser = new SseParser();
    expect(parser.feed('data: partial')).toEqual([]);
    expect(parser.feed(' more\n')).toEqual([]);
    expect(parser.feed('\n')).toEqual([message('partial more')]);
    expect(parser.flush()).toEqual([]);
  });

  it('flushes a trailing event that never received a blank line', () => {
    const parser = new SseParser();
    expect(parser.feed('id: 3\ndata: no-terminator')).toEqual([]);
    expect(parser.flush()).toEqual([message('no-terminator', { id: '3' })]);
    expect(parser.flush()).toEqual([]);
  });

  it('flushes a trailing line that ended with a newline but no blank line', () => {
    const parser = new SseParser();
    expect(parser.feed('data: last\n')).toEqual([]);
    expect(parser.flush()).toEqual([message('last')]);
  });

  it('strips a trailing CR left at EOF during flush', () => {
    const parser = new SseParser();
    expect(parser.feed('data: crlf\r')).toEqual([]);
    expect(parser.flush()).toEqual([message('crlf')]);
  });

  it('treats an empty chunk as a no-op', () => {
    const parser = new SseParser();
    expect(parser.feed('')).toEqual([]);
    expect(parser.feed('data: x')).toEqual([]);
    expect(parser.feed('')).toEqual([]);
    expect(parser.feed('\n\n')).toEqual([message('x')]);
  });

  it('handles a CRLF split across chunks at every byte boundary', () => {
    const wire = 'id: 1\r\nevent: tick\r\ndata: first\r\ndata: second\r\n\r\nid: 2\r\ndata: next\r\n\r\n';
    const expected = parseSse(wire);
    for (let index = 1; index < wire.length; index += 1) {
      const chunks = [wire.slice(0, index), wire.slice(index)];
      expect(feedChunks(chunks)).toEqual(expected);
    }
    expect(feedChunks(wire.split(''))).toEqual(expected);
  });

  it('handles a chunk ending in CR followed by a chunk starting with LF', () => {
    const parser = new SseParser();
    const events: SseEvent[] = [];
    events.push(...parser.feed('data: value\r'));
    events.push(...parser.feed('\n\r\n'));
    events.push(...parser.flush());
    expect(events).toEqual([message('value')]);
  });

  it('handles an event split across many small chunks', () => {
    const wire = 'data: multi\n\nid: 2\nevent: e\ndata: a\ndata: b\n\ndata: tail';
    const expected = parseSse(wire);
    const events = feedChunks(wire.split(''));
    expect(events).toEqual(expected);
  });

  it('round-trips frames through encodeSseFrame', () => {
    const wire = encodeSseFrame({ id: 5, event: 'custom', data: 'a\nb' });
    expect(parseSse(wire)).toEqual([message('a\nb', { event: 'custom', id: '5' })]);
    expect(parseSse(encodeSseFrame({ data: 'only' }))).toEqual([message('only')]);
  });
});

describe('SseParser properties', () => {
  it('round-trips arbitrary encoded frames and is invariant to chunk splits', () => {
    fc.assert(
      fc.property(
        fc.array(FRAME_ARB, { maxLength: 6 }),
        fc.array(fc.nat(), { maxLength: 10 }),
        (frames, rawPositions) => {
          const wire = frames
            .map((frame) =>
              encodeSseFrame(
                frame.event === undefined
                  ? { id: frame.id, data: frame.data }
                  : { id: frame.id, event: frame.event, data: frame.data },
              ),
            )
            .join('');
          const whole = parseSse(wire);
          const expected = frames.map((frame) =>
            message(frame.data, {
              event: frame.event ?? 'message',
              id: String(frame.id),
            }),
          );
          expect(whole).toEqual(expected);
          const positions = rawPositions.map((pos) => (wire.length === 0 ? 0 : pos % wire.length));
          expect(feedChunks(splitAt(wire, positions))).toEqual(whole);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('never drops or reorders events for arbitrary chunkings of random text', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom('data: a\n', 'data: b\r\n', '\n', '\r\n', ': c\n', 'event: e\n', 'id: 1\n'), {
          maxLength: 20,
        }),
        fc.array(fc.nat(), { maxLength: 12 }),
        (parts, rawPositions) => {
          const wire = parts.join('');
          const whole = parseSse(wire);
          const positions = rawPositions.map((pos) => (wire.length === 0 ? 0 : 1 + (pos % Math.max(1, wire.length - 1))));
          expect(feedChunks(splitAt(wire, positions))).toEqual(whole);
        },
      ),
      { numRuns: 100 },
    );
  });
});
