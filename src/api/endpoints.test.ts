import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiUrl, endpoints } from './endpoints';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('apiUrl', () => {
  it('keeps API paths at the origin root under a sub-path Vite base', () => {
    vi.stubEnv('BASE_URL', '/energent-task-page/');
    expect(new URL(apiUrl(endpoints.conversations)).pathname).toBe('/api/conversations');
    expect(new URL(apiUrl(endpoints.taskEvents('task_1', '7'))).pathname).toBe('/api/tasks/task_1/events');
  });

  it('produces the same root-relative URL for the default base', () => {
    const url = new URL(apiUrl(endpoints.tasks));
    expect(url.pathname).toBe('/api/tasks');
  });
});
