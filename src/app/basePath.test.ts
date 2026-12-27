import { describe, expect, it } from 'vitest';
import { mockWorkerUrl, normalizeBase, routerBasename } from './basePath';

describe('basePath', () => {
  it.each([
    { base: '/', basename: '/', worker: '/mockServiceWorker.js', normalized: '/' },
    { base: '/repo/', basename: '/repo', worker: '/repo/mockServiceWorker.js', normalized: '/repo/' },
    { base: '/repo', basename: '/repo', worker: '/repo/mockServiceWorker.js', normalized: '/repo/' },
    {
      base: '/energent-task-page/',
      basename: '/energent-task-page',
      worker: '/energent-task-page/mockServiceWorker.js',
      normalized: '/energent-task-page/',
    },
    { base: '', basename: '/', worker: '/mockServiceWorker.js', normalized: '/' },
    { base: 'repo/', basename: '/repo', worker: '/repo/mockServiceWorker.js', normalized: '/repo/' },
  ])(
    'maps base $base to normalized $normalized, router basename $basename and worker $worker',
    ({ base, basename, worker, normalized }) => {
      expect(normalizeBase(base)).toBe(normalized);
      expect(routerBasename(base)).toBe(basename);
      expect(mockWorkerUrl(base)).toBe(worker);
    },
  );
});
