const SAFE_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

/** Relative URLs resolve against an https base so they inherit a safe protocol. */
const RELATIVE_BASE = 'https://relative.invalid/';

/**
 * True when `value` may be placed in an `href`/`src`: absolute `http:`/`https:`
 * URLs and relative URLs only. The value is parsed with the same WHATWG URL
 * parser browsers use, so mixed case (`JavaScript:`), embedded tabs/newlines
 * and leading control characters resolve to their real protocol before the check.
 */
export function isSafeUrl(value: string | null | undefined): boolean {
  if (value === null || value === undefined) return false;
  const trimmed = value.trim();
  if (trimmed === '') return false;
  try {
    return SAFE_PROTOCOLS.has(new URL(trimmed, RELATIVE_BASE).protocol);
  } catch {
    return false;
  }
}
