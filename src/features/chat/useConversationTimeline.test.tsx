import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { errorResponse, FetchRouter, jsonResponse, type RouteHandler } from '../../test/fetch';
import { assistantItem, messagesPage, runState, userItem, wireEvent } from '../../test/factories';
import { createTestQueryClient } from '../../test/render';
import { useRunStore } from '../run/runStore';
import { useConversationTimeline } from './useConversationTimeline';

const HISTORY_PATH = '/api/v1/shared/conv_1/messages';

function createWrapper(client: QueryClient): (props: { children: ReactNode }) => ReactNode {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

let router: FetchRouter;
let client: QueryClient;

beforeEach(() => {
  localStorage.clear();
  useRunStore.getState().resetAll();
  router = new FetchRouter().install();
  client = createTestQueryClient();
});

afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
});

function renderTimeline(
  conversationId: string | null = 'conv_1',
  options: { historyEnabled?: boolean } = {},
) {
  return renderHook(() => useConversationTimeline(conversationId, options), {
    wrapper: createWrapper(client),
  });
}

describe('useConversationTimeline', () => {
  it('flattens history pages oldest → newest and exposes loading flags', async () => {
    const pageOne = messagesPage(
      [
        wireEvent({ type: 'user', text: 'Q2', message_id: 'u2' }),
        wireEvent({ type: 'assistant', text: 'A2', message_id: 'a2' }),
      ],
      { hasMore: true, nextCursor: 'c1' },
    );
    const pageTwo = messagesPage([
      wireEvent({ type: 'user', text: 'Q1', message_id: 'u1' }),
      wireEvent({ type: 'assistant', text: 'A1', message_id: 'a1' }),
    ]);
    router.get(HISTORY_PATH, (_request, url) =>
      jsonResponse(url.searchParams.get('cursor') === 'c1' ? pageTwo : pageOne),
    );

    const { result } = renderTimeline();
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(result.current.isError).toBe(false);
    const summary = result.current.items.map((item) =>
      item.type === 'user' || item.type === 'assistant' ? `${item.type}:${item.text}` : item.type,
    );
    expect(summary).toEqual(['user:Q2', 'assistant:A2']);
    expect(result.current.hasEarlier).toBe(true);
    expect(result.current.isLoadingEarlier).toBe(false);
    expect(router.calls).toHaveLength(1);
    expect(router.calls[0]?.pathname).toBe(HISTORY_PATH);
    expect(router.calls[0]?.search).toBe('?limit=100');

    act(() => {
      result.current.loadEarlier();
    });
    await waitFor(() => {
      expect(result.current.items).toHaveLength(4);
    });
    const flattened = result.current.items.map((item) =>
      item.type === 'user' || item.type === 'assistant' ? `${item.type}:${item.text}` : item.type,
    );
    expect(flattened).toEqual(['user:Q1', 'assistant:A1', 'user:Q2', 'assistant:A2']);
    expect(result.current.hasEarlier).toBe(false);
  });

  it('loads earlier pages with next_cursor and clears hasEarlier on the last page', async () => {
    const pageOne = messagesPage([wireEvent({ type: 'user', text: 'Newer', message_id: 'u2' })], {
      hasMore: true,
      nextCursor: 'cursor_abc',
    });
    const pageTwo = messagesPage([wireEvent({ type: 'user', text: 'Older', message_id: 'u1' })]);
    router.get(HISTORY_PATH, (_request, url) =>
      jsonResponse(url.searchParams.get('cursor') === 'cursor_abc' ? pageTwo : pageOne),
    );

    const { result } = renderTimeline();
    await waitFor(() => {
      expect(result.current.items).toHaveLength(1);
    });
    expect(result.current.hasEarlier).toBe(true);

    act(() => {
      result.current.loadEarlier();
    });
    await waitFor(() => {
      expect(result.current.items).toHaveLength(2);
    });
    expect(result.current.hasEarlier).toBe(false);
    expect(router.calls).toHaveLength(2);
    expect(router.calls[1]?.search).toBe('?limit=100&cursor=cursor_abc');
    const texts = result.current.items.map((item) => (item.type === 'user' ? item.text : item.type));
    expect(texts).toEqual(['Older', 'Newer']);
  });

  it('reports isLoadingEarlier while fetching the next page and ignores duplicate loadEarlier calls', async () => {
    let releaseSecond: ((response: Response) => void) | undefined;
    const secondPage = new Promise<Response>((resolve) => {
      releaseSecond = resolve;
    });
    const pageOne = messagesPage([wireEvent({ type: 'user', text: 'Newer', message_id: 'u2' })], {
      hasMore: true,
      nextCursor: 'c1',
    });
    router.get(HISTORY_PATH, (_request, url) => {
      if (url.searchParams.get('cursor') === 'c1') return secondPage;
      return jsonResponse(pageOne);
    });

    const { result } = renderTimeline();
    await waitFor(() => {
      expect(result.current.hasEarlier).toBe(true);
    });
    act(() => {
      result.current.loadEarlier();
    });
    await waitFor(() => {
      expect(result.current.isLoadingEarlier).toBe(true);
    });
    act(() => {
      result.current.loadEarlier();
    });
    expect(router.calls).toHaveLength(2);

    releaseSecond?.(
      jsonResponse(messagesPage([wireEvent({ type: 'user', text: 'Older', message_id: 'u1' })])),
    );
    await waitFor(() => {
      expect(result.current.isLoadingEarlier).toBe(false);
    });
    expect(result.current.items).toHaveLength(2);
    expect(router.calls).toHaveLength(2);
  });

  it('does nothing on loadEarlier when there is no earlier page', async () => {
    router.get(HISTORY_PATH, () =>
      jsonResponse(messagesPage([wireEvent({ type: 'user', text: 'Only', message_id: 'u1' })])),
    );
    const { result } = renderTimeline();
    await waitFor(() => {
      expect(result.current.items).toHaveLength(1);
    });
    expect(result.current.hasEarlier).toBe(false);
    act(() => {
      result.current.loadEarlier();
    });
    expect(router.calls).toHaveLength(1);
  });

  it('disables history for draft conversations without fetching', async () => {
    const { result } = renderTimeline('draft_abc123');
    await act(async () => {
      await Promise.resolve();
    });
    expect(router.calls).toHaveLength(0);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.hasEarlier).toBe(false);
    expect(result.current.items).toEqual([]);
    act(() => {
      result.current.loadEarlier();
    });
    expect(router.calls).toHaveLength(0);
  });

  it('does not fetch when conversationId is null', async () => {
    const { result } = renderTimeline(null);
    await act(async () => {
      await Promise.resolve();
    });
    expect(router.calls).toHaveLength(0);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.items).toEqual([]);
    expect(result.current.activeRun).toBeNull();
    expect(result.current.lastRun).toBeNull();
  });

  it('honours an explicit historyEnabled: false override', async () => {
    const { result } = renderTimeline('conv_1', { historyEnabled: false });
    await act(async () => {
      await Promise.resolve();
    });
    expect(router.calls).toHaveLength(0);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.hasEarlier).toBe(false);
  });

  it('merges local run overlay items with server items, letting server items win duplicate ids', async () => {
    router.get(HISTORY_PATH, () =>
      jsonResponse(
        messagesPage([
          wireEvent({ type: 'user', text: 'Hello', message_id: 'u1' }),
          wireEvent({ type: 'assistant', text: 'Server reply', message_id: 'a1' }),
        ]),
      ),
    );
    useRunStore.setState({
      runs: {
        run_1: runState({
          runId: 'run_1',
          conversationId: 'conv_1',
          status: 'running',
          lastEventId: 4,
          items: [
            assistantItem({ id: 'msg:a1:assistant', text: 'Overlay duplicate' }),
            assistantItem({ id: 'msg:overlay:assistant', text: 'Overlay only' }),
          ],
        }),
      },
      conversationRuns: { conv_1: ['run_1'] },
      activeByConversation: { conv_1: 'run_1' },
      connections: {
        run_1: {
          status: 'open',
          attempt: 0,
          resynced: true,
          stalledSince: null,
          error: null,
          updatedAt: 1,
        },
      },
    });

    const { result } = renderTimeline();
    await waitFor(() => {
      expect(result.current.items).toHaveLength(3);
    });
    const texts = result.current.items.map((item) =>
      item.type === 'user' || item.type === 'assistant' ? item.text : item.type,
    );
    expect(texts).toEqual(['Hello', 'Server reply', 'Overlay only']);
    expect(result.current.runIds).toEqual(['run_1']);
    expect(result.current.runs['run_1']?.runId).toBe('run_1');
    expect(result.current.activeRunId).toBe('run_1');
    expect(result.current.activeRun?.runId).toBe('run_1');
    expect(result.current.lastRun?.runId).toBe('run_1');
    expect(result.current.activeConnection?.status).toBe('open');
    expect(result.current.activeConnection?.resynced).toBe(true);
  });

  it('surfaces history errors and recovers on refetch', async () => {
    let attempts = 0;
    const handler: RouteHandler = () => {
      attempts += 1;
      if (attempts === 1) return errorResponse(404, 'Conversation not found');
      return jsonResponse(messagesPage([wireEvent({ type: 'user', text: 'Recovered', message_id: 'u1' })]));
    };
    router.get(HISTORY_PATH, handler);

    const { result } = renderTimeline();
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.isLoading).toBe(false);
    expect(result.current.items).toEqual([]);
    expect(result.current.error).toBeInstanceOf(Error);
    expect((result.current.error as Error).message).toBe('Conversation not found');
    expect(router.calls).toHaveLength(1);

    act(() => {
      result.current.refetch();
    });
    await waitFor(() => {
      expect(result.current.items).toHaveLength(1);
    });
    expect(result.current.isError).toBe(false);
    expect(router.calls).toHaveLength(2);
  });

  it('keeps overlay items visible even when history fails', async () => {
    router.get(HISTORY_PATH, () => errorResponse(404, 'Missing history'));
    useRunStore.setState({
      runs: {
        run_2: runState({
          runId: 'run_2',
          conversationId: 'conv_1',
          status: 'success',
          items: [userItem({ id: 'msg_sub', text: 'Local prompt' })],
        }),
      },
      conversationRuns: { conv_1: ['run_2'] },
      activeByConversation: { conv_1: null },
    });
    const { result } = renderTimeline();
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.items.map((item) => item.id)).toEqual(['msg_sub']);
    expect(result.current.activeRun).toBeNull();
    expect(result.current.lastRun?.runId).toBe('run_2');
    expect(result.current.activeConnection).toBeUndefined();
  });
});
