import { setupWorker } from 'msw/browser';
import { createHandlers, remoteFixtures, type StartMockOptions } from '../../mock-backend.mjs';
import { mockWorkerUrl } from './basePath';

/**
 * Sub-path hosting variant of the vendored `startMock()`: MSW's default worker URL
 * (`/mockServiceWorker.js`) 404s under a Vite `base`, so the same handlers are
 * started with an explicit service-worker URL and the options `startMockWorker`
 * uses (`onUnhandledRequest` default "bypass", quiet logging).
 */
export async function startMockAtSubpath(base: string, options: StartMockOptions = {}): Promise<unknown> {
  const { speed, defaultScenario, onUnhandledRequest, ...fixtureOptions } = options;
  const worker = setupWorker(
    ...createHandlers({
      fixtures: remoteFixtures(fixtureOptions),
      ...(speed === undefined ? {} : { speed }),
      ...(defaultScenario === undefined ? {} : { defaultScenario }),
    }),
  );
  await worker.start({
    serviceWorker: { url: mockWorkerUrl(base) },
    onUnhandledRequest: onUnhandledRequest ?? 'bypass',
    quiet: true,
  });
  return worker;
}
