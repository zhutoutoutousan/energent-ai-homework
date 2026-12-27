import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { userItem } from '../../test/factories';
import type { TimelineItem } from '../events/timelineTypes';
import { mergeTimeline } from './mergeTimeline';

function users(ids: readonly string[], prefix = ''): TimelineItem[] {
  return ids.map((id) => userItem({ id, text: `${prefix}${id}` }));
}

describe('mergeTimeline (concrete cases)', () => {
  it('returns an empty list for two empty inputs', () => {
    expect(mergeTimeline([], [])).toEqual([]);
  });

  it('returns a copy of base when overlay is empty', () => {
    const base = users(['a', 'b']);
    const merged = mergeTimeline(base, []);
    expect(merged).toEqual(base);
    expect(merged).not.toBe(base);
  });

  it('returns overlay items when base is empty', () => {
    const overlay = users(['x', 'y']);
    expect(mergeTimeline([], overlay)).toEqual(overlay);
  });

  it('lets base win on duplicate ids and keeps base order', () => {
    const base = users(['a', 'b'], 'base:');
    const overlay = users(['b', 'c'], 'overlay:');
    const merged = mergeTimeline(base, overlay);
    expect(merged.map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(merged[1]).toBe(base[1]);
    expect(merged[0]).toBe(base[0]);
    expect(merged[2]).toBe(overlay[1]);
  });

  it('appends overlay-only ids in overlay order after base items', () => {
    const base = users(['a', 'b']);
    const overlay = users(['c', 'd', 'e']);
    expect(mergeTimeline(base, overlay).map((item) => item.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('dedupes duplicate ids within base, keeping the first occurrence', () => {
    const first = userItem({ id: 'a', text: 'first' });
    const second = userItem({ id: 'a', text: 'second' });
    const merged = mergeTimeline([first, second, userItem({ id: 'b', text: 'b' })], []);
    expect(merged.map((item) => item.id)).toEqual(['a', 'b']);
    expect(merged[0]).toBe(first);
  });

  it('dedupes duplicate ids within overlay, keeping the first occurrence', () => {
    const first = userItem({ id: 'x', text: 'first' });
    const second = userItem({ id: 'x', text: 'second' });
    const merged = mergeTimeline([], [first, second]);
    expect(merged.map((item) => item.id)).toEqual(['x']);
    expect(merged[0]).toBe(first);
  });

  it('handles interleaved duplicates across base and overlay', () => {
    const base = users(['a', 'b', 'a', 'c']);
    const overlay = users(['c', 'b', 'd', 'd']);
    const merged = mergeTimeline(base, overlay);
    expect(merged.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(merged).toHaveLength(4);
  });

  it('does not mutate either input array', () => {
    const base = users(['a', 'b']);
    const overlay = users(['b', 'c']);
    const baseSnapshot = [...base];
    const overlaySnapshot = [...overlay];
    mergeTimeline(base, overlay);
    expect(base).toEqual(baseSnapshot);
    expect(overlay).toEqual(overlaySnapshot);
  });

  it('is idempotent when re-merging the result over the same base', () => {
    const base = users(['a', 'b']);
    const overlay = users(['b', 'c']);
    const once = mergeTimeline(base, overlay);
    const twice = mergeTimeline(base, once);
    expect(twice.map((item) => item.id)).toEqual(once.map((item) => item.id));
    expect(twice).toEqual(once);
  });

  it('is idempotent when merging an overlay with itself', () => {
    const overlay = users(['a', 'b', 'a', 'c']);
    const once = mergeTimeline(overlay, overlay);
    const twice = mergeTimeline(once, overlay);
    expect(twice.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });
});

/* --- Property tests ---------------------------------------------------------- */

const idArb = fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f');

const itemArrayArb: fc.Arbitrary<TimelineItem[]> = fc.array(
  fc.record({
    id: idArb,
    text: fc.string({ maxLength: 8 }),
  }),
  { maxLength: 20 },
).map((rows) => rows.map((row) => userItem({ id: row.id, text: row.text })));

function idsOf(items: readonly TimelineItem[]): string[] {
  return items.map((item) => item.id);
}

function isSubsequence(needle: readonly string[], haystack: readonly string[]): boolean {
  let index = 0;
  for (const value of haystack) {
    if (index < needle.length && value === needle[index]) index += 1;
  }
  return index === needle.length;
}

function dedupe(items: readonly TimelineItem[]): TimelineItem[] {
  const seen = new Set<string>();
  const out: TimelineItem[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

describe('mergeTimeline (properties)', () => {
  it('produces unique ids and contains every distinct id exactly once', () => {
    fc.assert(
      fc.property(itemArrayArb, itemArrayArb, (base, overlay) => {
        const merged = mergeTimeline(base, overlay);
        const ids = idsOf(merged);
        expect(new Set(ids).size).toBe(ids.length);
        const union = new Set([...idsOf(base), ...idsOf(overlay)]);
        expect(new Set(ids)).toEqual(union);
        expect(merged).toHaveLength(union.size);
      }),
    );
  });

  it('starts with the deduped base in its original order', () => {
    fc.assert(
      fc.property(itemArrayArb, itemArrayArb, (base, overlay) => {
        const merged = mergeTimeline(base, overlay);
        const dedupedBase = dedupe(base);
        expect(idsOf(merged).slice(0, dedupedBase.length)).toEqual(idsOf(dedupedBase));
        // Base item references win over overlay collisions.
        for (let i = 0; i < dedupedBase.length; i += 1) {
          expect(merged[i]).toBe(dedupedBase[i]);
        }
      }),
    );
  });

  it('appends overlay-only items preserving overlay order and reference identity', () => {
    fc.assert(
      fc.property(itemArrayArb, itemArrayArb, (base, overlay) => {
        const baseIds = new Set(idsOf(base));
        const expectedOverlay = dedupe(overlay).filter((item) => !baseIds.has(item.id));
        const merged = mergeTimeline(base, overlay);
        const mergedIds = idsOf(merged);
        const baseDedupe = dedupe(base);
        const tail = merged.slice(baseDedupe.length);
        expect(idsOf(tail)).toEqual(idsOf(expectedOverlay));
        for (let i = 0; i < expectedOverlay.length; i += 1) {
          expect(tail[i]).toBe(expectedOverlay[i]);
        }
        expect(isSubsequence(idsOf(expectedOverlay), mergedIds)).toBe(true);
      }),
    );
  });

  it('is idempotent: merge(base, merge(base, overlay)) equals merge(base, overlay)', () => {
    fc.assert(
      fc.property(itemArrayArb, itemArrayArb, (base, overlay) => {
        const once = mergeTimeline(base, overlay);
        const twice = mergeTimeline(base, once);
        expect(idsOf(twice)).toEqual(idsOf(once));
        for (let i = 0; i < once.length; i += 1) {
          expect(twice[i]).toBe(once[i]);
        }
      }),
    );
  });

  it('never loses items: result length is between deduped base and the id union', () => {
    fc.assert(
      fc.property(itemArrayArb, itemArrayArb, (base, overlay) => {
        const merged = mergeTimeline(base, overlay);
        const baseDedupe = dedupe(base);
        const union = new Set([...idsOf(base), ...idsOf(overlay)]);
        expect(merged.length).toBeGreaterThanOrEqual(baseDedupe.length);
        expect(merged.length).toBeLessThanOrEqual(union.size);
      }),
    );
  });

  it('is symmetric in set content: merge(a, b) and merge(b, a) hold the same id set', () => {
    fc.assert(
      fc.property(itemArrayArb, itemArrayArb, (a, b) => {
        const ab = new Set(idsOf(mergeTimeline(a, b)));
        const ba = new Set(idsOf(mergeTimeline(b, a)));
        expect(ab).toEqual(ba);
      }),
    );
  });

  it('is a no-op for overlay items already present in base', () => {
    fc.assert(
      fc.property(itemArrayArb, itemArrayArb, (base, extra) => {
        const baseDedupe = dedupe(base);
        const merged = mergeTimeline(base, extra);
        const mergedAgain = mergeTimeline(base, [...extra, ...baseDedupe]);
        expect(idsOf(mergedAgain)).toEqual(idsOf(merged));
      }),
    );
  });
});
