import { describe, expect, it } from 'vitest';
import type { SseEvent } from '../../lib/sse';
import { decodeSseFrame, decodeStreamEvent, parseFrameId } from './frameCodec';

function sse(frame: { id?: string; data: string }): SseEvent {
  return { event: 'message', data: frame.data, id: frame.id, retry: undefined };
}

describe('decodeStreamEvent', () => {
  it('returns null for non-object payloads', () => {
    expect(decodeStreamEvent(null)).toBeNull();
    expect(decodeStreamEvent(undefined)).toBeNull();
    expect(decodeStreamEvent(42)).toBeNull();
    expect(decodeStreamEvent('text_delta')).toBeNull();
    expect(decodeStreamEvent([])).toBeNull();
  });

  it('decodes text_delta payloads', () => {
    expect(decodeStreamEvent({ type: 'text_delta', message_id: 'm1', delta: 'Hello' })).toEqual({
      type: 'text_delta',
      message_id: 'm1',
      delta: 'Hello',
    });
    expect(decodeStreamEvent({ type: 'text_delta', message_id: 'm1', delta: '' })).toEqual({
      type: 'text_delta',
      message_id: 'm1',
      delta: '',
    });
  });

  it('drops malformed text_delta payloads without falling through to wire events', () => {
    expect(decodeStreamEvent({ type: 'text_delta', message_id: 'm1' })).toBeNull();
    expect(decodeStreamEvent({ type: 'text_delta', message_id: '', delta: 'x' })).toBeNull();
    expect(decodeStreamEvent({ type: 'text_delta', delta: 'x' })).toBeNull();
    expect(decodeStreamEvent({ type: 'text_delta', message_id: 'm1', delta: 5 })).toBeNull();
  });

  it('decodes error payloads with optional code and retryable', () => {
    expect(decodeStreamEvent({ type: 'error', message: 'boom' })).toEqual({
      type: 'error',
      code: undefined,
      message: 'boom',
      retryable: undefined,
    });
    expect(
      decodeStreamEvent({ type: 'error', code: 'rate_limit', message: 'slow down', retryable: false }),
    ).toEqual({ type: 'error', code: 'rate_limit', message: 'slow down', retryable: false });
  });

  it('drops malformed error payloads', () => {
    expect(decodeStreamEvent({ type: 'error' })).toBeNull();
    expect(decodeStreamEvent({ type: 'error', message: 5 })).toBeNull();
    expect(decodeStreamEvent({ type: 'error', message: 'x', retryable: 'yes' })).toBeNull();
  });

  it('decodes task_ended payloads', () => {
    expect(decodeStreamEvent({ type: 'task_ended' })).toEqual({ type: 'task_ended' });
    expect(decodeStreamEvent({ type: 'task_ended', extra: 'ignored' })).toEqual({ type: 'task_ended' });
  });

  it('decodes generic wire events with schema defaults', () => {
    const decoded = decodeStreamEvent({
      type: 'tool_result',
      action: 'read_completed',
      tool_use_id: 'call_1',
      text: null,
      visualization: { type: 'text', text: 'x' },
    });
    expect(decoded).toMatchObject({
      type: 'wire',
      event: {
        type: 'tool_result',
        action: 'read_completed',
        tool_use_id: 'call_1',
        text: '',
        message_id: '',
        visualization: { type: 'text', text: 'x' },
      },
    });
    expect(decodeStreamEvent({ type: 'assistant', text: 'hello', message_id: 'm1' })).toMatchObject({
      type: 'wire',
      event: { type: 'assistant', text: 'hello', message_id: 'm1' },
    });
  });

  it('treats unknown non-empty event types as wire events but rejects invalid shapes', () => {
    const unknown = decodeStreamEvent({ type: 'future_event', payload: 1 });
    expect(unknown).toMatchObject({ type: 'wire', event: { type: 'future_event' } });
    expect(decodeStreamEvent({})).toBeNull();
    expect(decodeStreamEvent({ type: '' })).toBeNull();
    expect(decodeStreamEvent({ type: 42 })).toBeNull();
    expect(decodeStreamEvent({ type: 'assistant', text: 5 })).toBeNull();
  });
});

describe('parseFrameId', () => {
  it('parses non-negative safe integers with surrounding whitespace', () => {
    expect(parseFrameId('0')).toBe(0);
    expect(parseFrameId('1')).toBe(1);
    expect(parseFrameId(' 42 ')).toBe(42);
    expect(parseFrameId('007')).toBe(7);
    expect(parseFrameId('9007199254740991')).toBe(9007199254740991);
  });

  it('returns null for missing, negative, fractional or non-numeric ids', () => {
    expect(parseFrameId(undefined)).toBeNull();
    expect(parseFrameId('')).toBeNull();
    expect(parseFrameId('   ')).toBeNull();
    expect(parseFrameId('-1')).toBeNull();
    expect(parseFrameId('+1')).toBeNull();
    expect(parseFrameId('1.5')).toBeNull();
    expect(parseFrameId('1e3')).toBeNull();
    expect(parseFrameId('0x10')).toBeNull();
    expect(parseFrameId('abc')).toBeNull();
    expect(parseFrameId('1 2')).toBeNull();
    expect(parseFrameId('9007199254740992')).toBeNull();
  });
});

describe('decodeSseFrame', () => {
  it('decodes frames with numeric ids and valid JSON payloads', () => {
    expect(decodeSseFrame(sse({ id: '1', data: '{"type":"task_ended"}' }))).toEqual({
      id: 1,
      event: { type: 'task_ended' },
    });
    expect(decodeSseFrame(sse({ id: '0', data: '{"type":"text_delta","message_id":"m1","delta":"hi"}' }))).toEqual({
      id: 0,
      event: { type: 'text_delta', message_id: 'm1', delta: 'hi' },
    });
    expect(decodeSseFrame(sse({ id: ' 7 ', data: '{"type":"error","message":"boom","retryable":true}' }))).toEqual({
      id: 7,
      event: { type: 'error', code: undefined, message: 'boom', retryable: true },
    });
  });

  it('drops frames without a usable id', () => {
    expect(decodeSseFrame(sse({ id: undefined, data: '{"type":"task_ended"}' }))).toBeNull();
    expect(decodeSseFrame(sse({ id: '', data: '{"type":"task_ended"}' }))).toBeNull();
    expect(decodeSseFrame(sse({ id: 'abc', data: '{"type":"task_ended"}' }))).toBeNull();
    expect(decodeSseFrame(sse({ id: '-3', data: '{"type":"task_ended"}' }))).toBeNull();
  });

  it('drops frames with invalid JSON or unrecognised payloads', () => {
    expect(decodeSseFrame(sse({ id: '1', data: 'not json' }))).toBeNull();
    expect(decodeSseFrame(sse({ id: '1', data: '' }))).toBeNull();
    expect(decodeSseFrame(sse({ id: '1', data: '42' }))).toBeNull();
    expect(decodeSseFrame(sse({ id: '1', data: 'null' }))).toBeNull();
    expect(decodeSseFrame(sse({ id: '1', data: '{"foo":"bar"}' }))).toBeNull();
    expect(decodeSseFrame(sse({ id: '1', data: '{"type":"text_delta","message_id":"m1"}' }))).toBeNull();
  });
});
