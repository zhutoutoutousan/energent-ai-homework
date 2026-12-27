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

export declare function startMock(options?: StartMockOptions): Promise<unknown>;
