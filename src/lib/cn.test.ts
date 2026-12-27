import { describe, expect, it } from 'vitest';
import { cn } from './cn';

describe('cn', () => {
  it('joins truthy strings in order', () => {
    expect(cn('a', 'b', 'c')).toBe('a b c');
  });

  it('skips falsy values', () => {
    expect(cn('a', false, null, undefined, '', 'b')).toBe('a b');
  });

  it('includes object keys whose values are true', () => {
    expect(cn('base', { active: true, hidden: false, extra: true })).toBe('base active extra');
  });

  it('returns an empty string when nothing is active', () => {
    expect(cn()).toBe('');
    expect(cn(null, undefined, false, {}, { off: false })).toBe('');
  });

  it('preserves duplicate entries without deduping', () => {
    expect(cn('a', 'a', { a: true })).toBe('a a a');
  });
});
