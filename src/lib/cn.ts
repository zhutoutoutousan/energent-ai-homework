export type ClassValue = string | false | null | undefined | Record<string, boolean>

/** Tiny classnames joiner (no dependency needed). */
export function cn(...values: ClassValue[]): string {
  const out: string[] = [];
  for (const value of values) {
    if (!value) continue;
    if (typeof value === 'string') {
      out.push(value);
    } else {
      for (const [key, on] of Object.entries(value)) {
        if (on) out.push(key);
      }
    }
  }
  return out.join(' ');
}
