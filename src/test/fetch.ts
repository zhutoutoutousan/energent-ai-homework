import { vi } from 'vitest';

export interface RecordedRequest {
  url: string;
  pathname: string;
  search: string;
  method: string;
  body: string | undefined;
  headers: HeadersInit | undefined;
  signal: AbortSignal | undefined;
}

export type RouteHandler = (request: RecordedRequest, url: URL) => Response | Promise<Response>;
export type RouteMatcher = string | ((url: URL) => boolean);

interface Route {
  method: string;
  matches: (url: URL) => boolean;
  handler: RouteHandler;
}

export interface FetchCall {
  url: string;
  method: string;
  body: string | undefined;
}

/**
 * Small typed fetch stub: register method+path handlers and inspect recorded
 * calls. Requests are matched against the last registered route so a test can
 * override an earlier default.
 */
export class FetchRouter {
  readonly calls: RecordedRequest[] = [];
  private readonly routes: Route[] = [];

  on(method: string, matcher: RouteMatcher, handler: RouteHandler): this {
    this.routes.push({
      method: method.toUpperCase(),
      matches: typeof matcher === 'string' ? (url) => url.pathname === matcher : matcher,
      handler,
    });
    return this;
  }

  get(matcher: RouteMatcher, handler: RouteHandler): this {
    return this.on('GET', matcher, handler);
  }

  post(matcher: RouteMatcher, handler: RouteHandler): this {
    return this.on('POST', matcher, handler);
  }

  /** Calls recorded for a given method, optionally filtered by path predicate. */
  findCalls(method: string, predicate: (call: FetchCall) => boolean = () => true): FetchCall[] {
    return this.calls
      .filter((call) => call.method === method.toUpperCase())
      .map((call) => ({ url: call.url, method: call.method, body: call.body }))
      .filter(predicate);
  }

  parseBody(call: FetchCall): unknown {
    if (call.body === undefined) return undefined;
    return JSON.parse(call.body) as unknown;
  }

  install(): this {
    vi.stubGlobal('fetch', this.fetchMock);
    return this;
  }

  private readonly fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    return this.dispatch(input, init);
  });

  private async dispatch(input: RequestInfo | URL, init: RequestInit | undefined): Promise<Response> {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const url = new URL(rawUrl, 'http://localhost');
    const request: RecordedRequest = {
      url: rawUrl,
      pathname: url.pathname,
      search: url.search,
      method: (init?.method ?? 'GET').toUpperCase(),
      body: typeof init?.body === 'string' ? init.body : undefined,
      headers: init?.headers,
      signal: init?.signal ?? undefined,
    };
    this.calls.push(request);
    for (let i = this.routes.length - 1; i >= 0; i -= 1) {
      const route = this.routes[i];
      if (route && route.method === request.method && route.matches(url)) {
        return await route.handler(request, url);
      }
    }
    throw new Error(`Unhandled fetch: ${request.method} ${url.pathname}${url.search}`);
  }
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function errorResponse(status: number, detail: string): Response {
  return jsonResponse({ detail }, status);
}

/** One SSE frame in the official wire format (`id: N` + `data: {...}`). */
export function sseFrame(id: number, payload: unknown): string {
  return `id: ${String(id)}\ndata: ${JSON.stringify(payload)}\n\n`;
}

export interface SseResponseOptions {
  /** Keep the stream open after the initial frames until the request aborts. */
  hang?: boolean;
  signal?: AbortSignal | undefined;
}

export function sseResponse(frames: readonly string[], options: SseResponseOptions = {}): Response {
  const encoder = new TextEncoder();
  const text = frames.join('');
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      if (text.length > 0) controller.enqueue(encoder.encode(text));
      if (options.hang !== true) {
        controller.close();
        return;
      }
      const close = (): void => {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      const signal = options.signal;
      if (signal) {
        if (signal.aborted) {
          close();
        } else {
          signal.addEventListener('abort', close, { once: true });
        }
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

export function deferred<T>(): Deferred<T> {
  const box: { resolve?: (value: T) => void; reject?: (reason: unknown) => void } = {};
  const promise = new Promise<T>((resolve, reject) => {
    box.resolve = resolve;
    box.reject = reject;
  });
  return {
    promise,
    resolve: (value: T) => {
      box.resolve?.(value);
    },
    reject: (reason: unknown) => {
      box.reject?.(reason);
    },
  };
}

/** Extracts the raw headers object (lowercase names) for assertions. */
export function headerValue(request: RecordedRequest, name: string): string | undefined {
  const headers = request.headers;
  if (!headers) return undefined;
  const lowered = name.toLowerCase();
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  if (Array.isArray(headers)) {
    for (const [key, value] of headers) {
      if (key.toLowerCase() === lowered) return value;
    }
    return undefined;
  }
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lowered) return value;
  }
  return undefined;
}
