/**
 * Single place where HTTP paths live (official contract, ground truth §8).
 *
 * Every path is relative to `<base>/api/` — the official mock backend (MSW
 * service worker) intercepts same-origin `/api/*` requests.
 */
export const endpoints = {
  conversations: 'conversations',

  sharedMessages(conversationId: string, query: { limit?: number; cursor?: string | null } = {}): string {
    const params = new URLSearchParams();
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    if (query.cursor) params.set('cursor', query.cursor);
    const search = params.toString();
    return `v1/shared/${encodeURIComponent(conversationId)}/messages${search ? `?${search}` : ''}`;
  },

  subagentEvents(conversationId: string, callId: string): string {
    return `v1/shared/${encodeURIComponent(conversationId)}/subagents/${encodeURIComponent(callId)}/messages`;
  },

  tasks: 'tasks',

  taskStop(taskId: string): string {
    return `tasks/${encodeURIComponent(taskId)}/stop`;
  },

  taskEvents(taskId: string, lastEventId: string | null = null): string {
    const params = new URLSearchParams();
    if (lastEventId !== null) params.set('last_event_id', lastEventId);
    const search = params.toString();
    return `tasks/${encodeURIComponent(taskId)}/events${search ? `?${search}` : ''}`;
  },
} as const;

/** Builds an absolute, same-origin URL under `<base>/api/`. */
export function apiUrl(path: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalized = `${base.replace(/\/+$/, '')}/api/${path.replace(/^\/+/, '')}`;
  const origin =
    typeof window !== 'undefined' && window.location.origin !== 'null'
      ? window.location.origin
      : 'http://localhost:3000';
  return new URL(normalized, origin).toString();
}
