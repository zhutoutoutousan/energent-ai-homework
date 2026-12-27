/**
 * Pure virtual-window and scroll-anchoring math.
 *
 * The chat timeline uses @tanstack/react-virtual for measured dynamic rows; these
 * helpers cover the uniform-height window estimator and the auto-follow decisions
 * around it, and are property-tested for bounds/ordering invariants.
 */
export interface VirtualRangeInput {
  scrollTop: number;
  viewportHeight: number;
  itemCount: number;
  estimateHeight: number;
  overscan?: number | undefined;
}

export interface VirtualRange {
  startIndex: number;
  endIndex: number; // exclusive
  totalSize: number;
  offsetTop: number;
}

export function computeVirtualRange(input: VirtualRangeInput): VirtualRange {
  const itemCount = Math.max(0, Math.floor(input.itemCount));
  const estimate = Math.max(1, input.estimateHeight);
  const overscan = Math.max(0, Math.floor(input.overscan ?? 0));
  const totalSize = itemCount * estimate;
  if (itemCount === 0) {
    return { startIndex: 0, endIndex: 0, totalSize: 0, offsetTop: 0 };
  }
  const viewport = Math.max(0, input.viewportHeight);
  const maxScrollTop = Math.max(0, totalSize - viewport);
  const scrollTop = Math.min(Math.max(0, input.scrollTop), maxScrollTop);
  const firstVisible = Math.floor(scrollTop / estimate);
  const lastVisible = Math.floor((scrollTop + viewport) / estimate);
  const startIndex = Math.max(0, Math.min(itemCount - 1, firstVisible - overscan));
  const endIndex = Math.min(itemCount, Math.max(startIndex + 1, lastVisible + 1 + overscan));
  return { startIndex, endIndex, totalSize, offsetTop: startIndex * estimate };
}

/** Returns the first index whose bottom edge is at/below `targetY` (binary search). */
export function findIndexAtOffset(offsets: readonly number[], targetY: number): number {
  if (offsets.length === 0) return 0;
  let low = 0;
  let high = offsets.length - 1;
  let result = 0;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const value = offsets[mid] ?? 0;
    if (value <= targetY) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result;
}

export interface FollowBottomInput {
  scrollTop: number;
  scrollHeight: number;
  viewportHeight: number;
  /** Distance from the bottom (px) still considered "pinned". */
  threshold?: number | undefined;
}

/** True when the user is at (or near) the bottom and should auto-follow new output. */
export function shouldFollowBottom(input: FollowBottomInput): boolean {
  const threshold = input.threshold ?? 96;
  const distance = input.scrollHeight - (input.scrollTop + input.viewportHeight);
  return distance <= threshold;
}

/** Clamps a desired scrollTop to the scrollable range (never negative/over-scrolled). */
export function clampScrollTop(desired: number, scrollHeight: number, viewportHeight: number): number {
  const max = Math.max(0, scrollHeight - viewportHeight);
  if (!Number.isFinite(desired)) return 0;
  return Math.min(Math.max(0, desired), max);
}

/** Keyboard step for sidebar/list navigation; wraps around and handles empty lists. */
export function nextIndex(current: number, delta: number, count: number): number {
  if (count <= 0) return -1;
  const normalized = ((current % count) + count) % count;
  return (normalized + delta + count) % count;
}
