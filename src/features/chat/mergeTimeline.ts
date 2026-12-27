import type { TimelineItem } from '../events/timelineTypes';

/**
 * Merges server history with locally-known run overlays into one stable,
 * duplicate-free timeline. Order is preserved (array order — wire timestamps
 * are unreliable); server items come first and win on id collisions, then any
 * overlay items not already present are appended.
 *
 * Property-tested: idempotent, dedupes by id, preserves every distinct item
 * exactly once, and never reorders existing entries.
 */
export function mergeTimeline(baseItems: readonly TimelineItem[], overlayItems: readonly TimelineItem[]): TimelineItem[] {
  const seen = new Set<string>();
  const merged: TimelineItem[] = [];
  for (const item of baseItems) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  for (const item of overlayItems) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return merged;
}
