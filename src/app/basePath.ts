/** Normalizes a Vite `base` to a leading- and trailing-slash path ("/" stays "/"). */
export function normalizeBase(base: string): string {
  const trimmed = base.trim();
  if (trimmed === '' || trimmed === '/') return '/';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${withLeading.replace(/\/+$/, '')}/`;
}

/** Router basename for a Vite `base`: "/" → "/", "/repo/" → "/repo", "/repo" → "/repo". */
export function routerBasename(base: string): string {
  const normalized = normalizeBase(base);
  return normalized === '/' ? '/' : normalized.slice(0, -1);
}

/**
 * Service-worker script URL for a Vite `base`: "/" → "/mockServiceWorker.js",
 * "/repo/" → "/repo/mockServiceWorker.js".
 */
export function mockWorkerUrl(base: string): string {
  return `${normalizeBase(base)}mockServiceWorker.js`;
}
