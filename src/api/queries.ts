import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, isRetryableApiError } from './client';

export const HISTORY_PAGE_LIMIT = 100;

export const queryKeys = {
  conversations: ['conversations'] as const,
  history: (conversationId: string) => ['conversations', conversationId, 'history'] as const,
  subagentEvents: (conversationId: string, callId: string) =>
    ['conversations', conversationId, 'subagents', callId] as const,
};

function retryOnce(failureCount: number, error: unknown): boolean {
  return failureCount < 1 && isRetryableApiError(error);
}

export function useConversations() {
  return useQuery({
    queryKey: queryKeys.conversations,
    queryFn: ({ signal }) => api.listConversations({ signal }),
    staleTime: 30_000,
    retry: retryOnce,
  });
}

/**
 * Paginated conversation history. The first request (no cursor) returns the
 * NEWEST page; `next_cursor` pages backwards into older messages.
 */
export function useConversationHistory(conversationId: string | undefined) {
  return useInfiniteQuery({
    queryKey: queryKeys.history(conversationId ?? ''),
    queryFn: ({ pageParam, signal }) =>
      api.fetchMessages(
        conversationId ?? '',
        { limit: HISTORY_PAGE_LIMIT, cursor: pageParam },
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => (lastPage.has_more ? lastPage.next_cursor : null),
    enabled: Boolean(conversationId),
    staleTime: 60_000,
    retry: retryOnce,
  });
}

export function useSubagentEvents(conversationId: string, callId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.subagentEvents(conversationId, callId),
    queryFn: ({ signal }) => api.fetchSubagentEvents(conversationId, callId, { signal }),
    enabled: enabled && callId.length > 0,
    staleTime: 5 * 60_000,
    retry: retryOnce,
  });
}
