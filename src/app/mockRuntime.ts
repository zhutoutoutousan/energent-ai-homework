import { setupWorker } from 'msw/browser';
import { createHandlers, type StartMockOptions } from '../../mock-backend.mjs';
import { demoSyntheticFixtures } from '../deploy/demoFixtures';
import { mockWorkerUrl } from './basePath';

/**
 * Sub-path hosting (GitHub Pages) variant of the vendored `startMock()`.
 *
 * The upstream shared-run fixtures API only allows the localhost origin, and
 * real shared-run data must not ship in a public repo, so this build serves a
 * clearly labelled SYNTHETIC demo fixture set instead of `remoteFixtures()`.
 * MSW's default worker URL (`/mockServiceWorker.js`) 404s under a Vite `base`,
 * so the same handlers are started with an explicit service-worker URL and the
 * options `startMockWorker` uses (`onUnhandledRequest` default "bypass", quiet
 * logging).
 */
export async function startDemoMock(base: string, options: StartMockOptions = {}): Promise<unknown> {
  const { speed, defaultScenario, onUnhandledRequest } = options;
  const worker = setupWorker(
    ...createHandlers({
      fixtures: demoSyntheticFixtures(base),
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
