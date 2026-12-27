import { useMemo } from 'react';
import { useConversationHistory } from '../../api/queries';
import { buildTimeline } from '../events/timelineBuilder';
import type { TimelineItem } from '../events/timelineTypes';
import type { ConnectionState } from '../run/runStore';
import { useRunStore } from '../run/runStore';
import type { RunState } from '../run/streamReducer';
import { mergeTimeline } from './mergeTimeline';

const EMPTY_IDS: readonly string[] = [];
const EMPTY_ITEMS: readonly TimelineItem[] = [];

/** Draft conversations (`draft_*`) have no shared run on the server. */
export function isDraftConversationId(conversationId: string | null): boolean {
  return conversationId?.startsWith('draft_') === true;
}

export interface ConversationTimeline {
  /** Server history merged with locally-known run overlays (deduped, ordered). */
  items: TimelineItem[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
  isFetching: boolean;
  /** True when older history pages exist (`has_more` on the oldest loaded page). */
  hasEarlier: boolean;
  isLoadingEarlier: boolean;
  loadEarlier: () => void;
  runIds: readonly string[];
  runs: Record<string, RunState>;
  activeRunId: string | null;
  activeRun: RunState | null;
  activeConnection: ConnectionState | undefined;
  lastRun: RunState | null;
}

/**
 * Single source for the merged timeline + live run state of one conversation.
 * History pages arrive newest-first; they are flattened oldest → newest and
 * turned into timeline items with the same builder the live stream uses.
 * Draft conversations (`draft_*`) have no shared run on the server, so history
 * stays disabled for them.
 */
export function useConversationTimeline(
  conversationId: string | null,
  options: { historyEnabled?: boolean } = {},
): ConversationTimeline {
  const historyEnabled = options.historyEnabled ?? (conversationId !== null && !isDraftConversationId(conversationId));
  const historyQuery = useConversationHistory(historyEnabled ? (conversationId ?? undefined) : undefined);

  const runIds = useRunStore((state) => (conversationId ? state.conversationRuns[conversationId] : undefined)) ?? EMPTY_IDS;
  const runs = useRunStore((state) => state.runs);
  const activeRunId = useRunStore((state) =>
    conversationId ? (state.activeByConversation[conversationId] ?? null) : null,
  );
  const activeConnection = useRunStore((state) => (activeRunId ? state.connections[activeRunId] : undefined));

  const pages = historyQuery.data?.pages;
  const serverItems = useMemo(() => {
    if (!pages || pages.length === 0) return EMPTY_ITEMS;
    const events = [];
    for (let i = pages.length - 1; i >= 0; i -= 1) {
      const page = pages[i];
      if (page) events.push(...page.events);
    }
    return events.length === 0 ? EMPTY_ITEMS : buildTimeline(events);
  }, [pages]);

  const overlayItems = useMemo(() => {
    const list: TimelineItem[] = [];
    for (const id of runIds) {
      const run = runs[id];
      if (run) list.push(...run.items);
    }
    return list;
  }, [runIds, runs]);

  const items = useMemo(() => mergeTimeline(serverItems, overlayItems), [serverItems, overlayItems]);

  const activeRun = activeRunId ? (runs[activeRunId] ?? null) : null;
  const lastRunId = runIds.length > 0 ? runIds[runIds.length - 1] : undefined;
  const lastRun = lastRunId ? (runs[lastRunId] ?? null) : null;

  return {
    items,
    isLoading: historyEnabled && historyQuery.isLoading,
    isError: historyQuery.isError,
    error: historyQuery.error,
    refetch: () => {
      void historyQuery.refetch();
    },
    isFetching: historyQuery.isFetching,
    hasEarlier: historyEnabled && historyQuery.hasNextPage,
    isLoadingEarlier: historyQuery.isFetchingNextPage,
    loadEarlier: () => {
      if (!historyQuery.hasNextPage || historyQuery.isFetchingNextPage) return;
      void historyQuery.fetchNextPage();
    },
    runIds,
    runs,
    activeRunId,
    activeRun,
    activeConnection,
    lastRun,
  };
}
