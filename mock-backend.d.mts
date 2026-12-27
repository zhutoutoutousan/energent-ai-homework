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

/** One shared run as returned by a fixtures provider (`run()`). */
export interface MockFixtureRun {
  key: string;
  shareId?: string;
  conversationId: string;
  title?: string;
  meta?: Record<string, unknown>;
  index?: Record<string, unknown>;
  events: unknown[];
  subagentCallIds?: string[];
  /** Raw wire events for one sub-agent call. */
  subagent?: (callId: string) => unknown[] | undefined | Promise<unknown[] | undefined>;
}

/**
 * Fixture bundle consumed by `createHandlers()`. Only `manifest` and `run` are
 * required; when `page` / `index` / `events` are omitted the handlers fall back
 * to history pagination and the run's own `events`.
 */
export interface MockFixtures {
  readonly manifest: () => unknown | Promise<unknown>;
  readonly run: (idOrKey: string) => MockFixtureRun | undefined | Promise<MockFixtureRun | undefined>;
  readonly page?: (...args: unknown[]) => unknown | Promise<unknown>;
  readonly index?: (...args: unknown[]) => unknown | Promise<unknown>;
  readonly events?: (...args: unknown[]) => unknown | Promise<unknown>;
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
