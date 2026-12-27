import type { RequestHandler } from 'msw';

export interface StartMockOptions {
  /** Divides every mock delay; values >= 1000 stream with zero delay. */
  speed?: number;
  /** Scenario used when `POST api/tasks` omits `scenario`. */
  defaultScenario?: 'happy' | 'slow_start' | 'burst' | 'tool_error' | 'drop' | 'long_history';
  /** Upstream API base for shared-run fixtures. */
  apiBase?: string;
  fetch?: typeof fetch;
  onProgress?: (info: unknown) => void;
  onUnhandledRequest?: 'bypass' | 'warn' | 'error';
}

/** Opaque fixture bundle produced by `remoteFixtures()` and consumed by `createHandlers()`. */
export interface MockFixtures {
  readonly manifest: () => Promise<unknown>;
  readonly run: (key: string) => Promise<unknown>;
  readonly page: (...args: unknown[]) => Promise<unknown>;
  readonly index: (...args: unknown[]) => Promise<unknown>;
  readonly events: (...args: unknown[]) => Promise<unknown>;
}

export interface CreateHandlersOptions {
  fixtures?: MockFixtures;
  speed?: number;
  defaultScenario?: StartMockOptions['defaultScenario'];
}

export interface RemoteFixturesOptions {
  apiBase?: string;
  fetcher?: typeof fetch;
  pageLimit?: number;
  onProgress?: (info: unknown) => void;
}

export declare function startMock(options?: StartMockOptions): Promise<unknown>;

export declare function createHandlers(options?: CreateHandlersOptions): RequestHandler[];

export declare function remoteFixtures(options?: RemoteFixturesOptions): MockFixtures;
