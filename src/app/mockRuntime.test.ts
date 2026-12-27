import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreateHandlersOptions } from '../../mock-backend.mjs';
import { startDemoMock } from './mockRuntime';

const mocks = vi.hoisted(() => ({
  setupWorker: vi.fn<(...handlers: unknown[]) => void>(),
  start: vi.fn<(options: Record<string, unknown>) => Promise<void>>(),
  createHandlers: vi.fn<(options: CreateHandlersOptions) => unknown[]>(),
}));

vi.mock('msw/browser', () => ({
  setupWorker: (...handlers: unknown[]): { start: (options: Record<string, unknown>) => Promise<void> } => {
    mocks.setupWorker(...handlers);
    return { start: mocks.start };
  },
}));

vi.mock('../../mock-backend.mjs', () => ({
  createHandlers: (options: CreateHandlersOptions): unknown[] => {
    mocks.createHandlers(options);
    return ['handler-a'];
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createHandlers.mockReturnValue(['handler-a']);
  mocks.start.mockResolvedValue(undefined);
});

describe('startDemoMock', () => {
  it('starts MSW with synthetic demo fixtures and the worker URL under the base', async () => {
    await startDemoMock('/energent-task-page/');

    expect(mocks.createHandlers).toHaveBeenCalledTimes(1);
    const options = mocks.createHandlers.mock.calls[0]?.[0];
    expect(options).toBeDefined();
    expect(options?.fixtures).toBeDefined();
    expect(options && 'speed' in options).toBe(false);
    expect(options && 'defaultScenario' in options).toBe(false);

    const manifest = (await options?.fixtures?.manifest()) as { runs: { title: string }[] };
    expect(manifest.runs[0]?.title).toContain('synthetic demo');

    expect(mocks.setupWorker).toHaveBeenCalledWith('handler-a');
    expect(mocks.start).toHaveBeenCalledWith({
      serviceWorker: { url: '/energent-task-page/mockServiceWorker.js' },
      onUnhandledRequest: 'bypass',
      quiet: true,
    });
  });

  it('forwards speed, defaultScenario and onUnhandledRequest overrides', async () => {
    await startDemoMock('/repo', {
      speed: 20,
      defaultScenario: 'burst',
      onUnhandledRequest: 'error',
    });

    const options = mocks.createHandlers.mock.calls[0]?.[0];
    expect(options?.speed).toBe(20);
    expect(options?.defaultScenario).toBe('burst');
    expect(mocks.start).toHaveBeenCalledWith({
      serviceWorker: { url: '/repo/mockServiceWorker.js' },
      onUnhandledRequest: 'error',
      quiet: true,
    });
  });
});
