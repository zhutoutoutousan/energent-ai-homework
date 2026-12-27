import { describe, expect, it } from 'vitest';
import { mockWorkerUrl, routerBasename } from './basePath';

describe('basePath', () => {
  it.each([
    { base: '/', basename: '/', worker: '/mockServiceWorker.js' },
    { base: '/repo/', basename: '/repo', worker: '/repo/mockServiceWorker.js' },
    { base: '/repo', basename: '/repo', worker: '/repo/mockServiceWorker.js' },
    {
      base: '/energent-task-page/',
      basename: '/energent-task-page',
      worker: '/energent-task-page/mockServiceWorker.js',
    },
    { base: '', basename: '/', worker: '/mockServiceWorker.js' },
    { base: 'repo/', basename: '/repo', worker: '/repo/mockServiceWorker.js' },
  ])('maps base $base to router basename $basename and worker $worker', ({ base, basename, worker }) => {
    expect(routerBasename(base)).toBe(basename);
    expect(mockWorkerUrl(base)).toBe(worker);
  });
});
