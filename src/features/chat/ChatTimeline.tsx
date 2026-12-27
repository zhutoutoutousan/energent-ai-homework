import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, Box, FileSearch, Factory, History, Loader2, Rocket, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { shouldFollowBottom } from '../../lib/virtualMath';
import type { TimelineItem } from '../events/timelineTypes';
import { renderChatItem } from './renderChatItem';

function estimateItemSize(item: TimelineItem | undefined): number {
  if (!item) return 120;
  switch (item.type) {
    case 'user':
      return 72;
    case 'assistant':
      return 160;
    case 'thinking':
      return 52;
    case 'tool':
      return 48;
    case 'plan':
      return 260;
    case 'question':
      return 300;
    case 'subagent':
      return 96;
    case 'file':
      return 112;
    case 'error':
      return 120;
    case 'context_usage':
      return 44;
    case 'compacting':
      return 44;
  }
}

const SUGGESTIONS: { title: string; detail: string; prompt: string; icon: typeof Rocket }[] = [
  {
    title: 'Robotic dog that climbs stairs',
    detail: 'Mechanism, gait controller, printable chassis',
    prompt: 'Design a robotic dog that can climb stairs. Propose the leg mechanism and a build plan.',
    icon: Rocket,
  },
  {
    title: 'Audit the supplier BOM',
    detail: 'Flag cost overruns against contract rates',
    prompt: 'Audit the supplier BOM for cost overruns against the contract rate cards.',
    icon: Factory,
  },
  {
    title: 'Convert bracket to STEP + 3MF',
    detail: 'Validate wall thickness and package print files',
    prompt: 'Convert the actuator bracket to STEP and 3MF for printing, and check minimum wall thickness.',
    icon: Box,
  },
  {
    title: 'Summarize warranty claims',
    detail: 'Cluster dealer spreadsheets by failure mode',
    prompt: 'Summarize warranty claims from the dealer spreadsheets and highlight the top three failure modes.',
    icon: FileSearch,
  },
];

interface ChatTimelineProps {
  conversationId: string;
  items: TimelineItem[];
  footer?: ReactNode;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string | undefined;
  onRetryLoad: () => void;
  onSelectSuggestion: (prompt: string) => void;
  /** True when older history pages are available on the server. */
  hasEarlier: boolean;
  isLoadingEarlier: boolean;
  onLoadEarlier: () => void;
}

interface ScrollAnchor {
  scrollHeight: number;
  scrollTop: number;
  firstId: string;
  count: number;
}

/** Virtualised chat timeline: renders only visible rows (4,200+ item histories stay fast). */
export function ChatTimeline({
  conversationId,
  items,
  footer,
  isLoading,
  isError,
  errorMessage,
  onRetryLoad,
  onSelectSuggestion,
  hasEarlier,
  isLoadingEarlier,
  onLoadEarlier,
}: ChatTimelineProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const followingRef = useRef(true);
  const anchorRef = useRef<ScrollAnchor | null>(null);
  const [following, setFollowing] = useState(true);
  const [showJump, setShowJump] = useState(false);

  const hasFooter = footer !== undefined && footer !== null;
  const leading = hasEarlier ? 1 : 0;
  const itemCount = leading + items.length + (hasFooter ? 1 : 0);

  const virtualizer = useVirtualizer({
    count: itemCount,
    getScrollElement: () => parentRef.current,
    estimateSize: (index) => {
      if (index < leading) return 64;
      const item = items[index - leading];
      return item ? estimateItemSize(item) : 120;
    },
    overscan: 8,
    paddingStart: 12,
    paddingEnd: 16,
    getItemKey: (index) => {
      if (index < leading) return '__earlier__';
      const item = items[index - leading];
      return item ? item.id : '__footer__';
    },
  });

  const isEmpty = items.length === 0;
  const scrollToBottom = useCallback(() => {
    const el = parentRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    window.requestAnimationFrame(() => {
      if (parentRef.current) parentRef.current.scrollTop = parentRef.current.scrollHeight;
    });
  }, []);

  // Reset follow state when switching conversations.
  useEffect(() => {
    followingRef.current = true;
    anchorRef.current = null;
    setFollowing(true);
    setShowJump(false);
  }, [conversationId]);

  // Keep pinned to the bottom while following (new items, streaming deltas, footer).
  useLayoutEffect(() => {
    if (!following) return;
    if (anchorRef.current) return;
    scrollToBottom();
  }, [following, items, itemCount, footer, scrollToBottom]);

  // Older pages prepend rows above the viewport — keep the previous first row
  // anchored so loading history never jumps the scroll position.
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const el = parentRef.current;
    if (!anchor || !el) return;
    const firstId = items[0]?.id ?? '';
    const grew = items.length > anchor.count || firstId !== anchor.firstId;
    if (!grew || isLoadingEarlier) return;
    const restore = (): void => {
      const current = parentRef.current;
      if (!current) return;
      current.scrollTop = anchor.scrollTop + (current.scrollHeight - anchor.scrollHeight);
    };
    restore();
    const raf = window.requestAnimationFrame(() => {
      restore();
      anchorRef.current = null;
    });
    return () => {
      window.cancelAnimationFrame(raf);
    };
  }, [items, isLoadingEarlier]);

  // Content height can change without `items` changing (row measurement, streaming
  // text reflow, card expansion) — stay pinned while the user is at the bottom.
  useEffect(() => {
    const inner = innerRef.current;
    if (!inner || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (followingRef.current && !anchorRef.current) scrollToBottom();
    });
    observer.observe(inner);
    return () => {
      observer.disconnect();
    };
  }, [scrollToBottom, isLoading, isError, isEmpty]);

  const handleScroll = (): void => {
    const el = parentRef.current;
    if (!el) return;
    const atBottom = shouldFollowBottom({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      viewportHeight: el.clientHeight,
      threshold: 96,
    });
    followingRef.current = atBottom;
    setFollowing((previous) => (previous === atBottom ? previous : atBottom));
    setShowJump((previous) => (previous === !atBottom ? previous : !atBottom));
  };

  const jumpToLatest = (): void => {
    followingRef.current = true;
    setFollowing(true);
    setShowJump(false);
    anchorRef.current = null;
    scrollToBottom();
  };

  const handleLoadEarlier = (): void => {
    const el = parentRef.current;
    if (!el || isLoadingEarlier) return;
    anchorRef.current = {
      scrollHeight: el.scrollHeight,
      scrollTop: el.scrollTop,
      firstId: items[0]?.id ?? '',
      count: items.length,
    };
    onLoadEarlier();
  };

  if (isLoading && items.length === 0) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6" role="status" aria-label="Loading conversation history">
        <div className="mx-auto max-w-3xl space-y-7">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className={cn('flex gap-3', row % 2 === 1 && 'flex-row-reverse')}>
              <div className="ev-skeleton h-8 w-8 shrink-0 rounded-lg" />
              <div className="w-full max-w-[70%] space-y-2">
                <div className="ev-skeleton h-3 w-24" />
                <div className="ev-skeleton h-4 w-full" />
                <div className="ev-skeleton h-4" style={{ width: `${String(70 - row * 9)}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (isError && items.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-10">
        <div
          role="alert"
          data-testid="history-error"
          className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 px-6 py-8 text-center"
        >
          <span className="grid h-10 w-10 place-items-center rounded-full bg-destructive/15 text-destructive" aria-hidden="true">
            <FileSearch size={20} />
          </span>
          <div>
            <h2 className="font-outfit text-base font-semibold">Could not load this conversation</h2>
            <p className="mt-1 text-sm text-muted-foreground">{errorMessage ?? 'The history request failed.'}</p>
          </div>
          <button
            type="button"
            onClick={onRetryLoad}
            data-testid="history-retry"
            className="rounded-lg bg-primary px-3.5 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (items.length === 0 && !hasFooter && !hasEarlier) {
    return (
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-6">
        <div className="mx-auto flex min-h-full max-w-2xl flex-col items-center justify-center gap-7 text-center">
          <div className="space-y-3">
            <span
              className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-primary via-primary to-violet-500 text-white shadow-lg shadow-primary/25"
              aria-hidden="true"
            >
              <Sparkles size={26} />
            </span>
            <div>
              <h1 className="font-outfit text-2xl font-bold tracking-tight sm:text-3xl">What should Energent work on?</h1>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
                Describe a task and the agent will plan it, run sub-agents in parallel, stream its progress, and hand back
                deliverables you can open right here.
              </p>
            </div>
          </div>
          <div className="grid w-full gap-2.5 sm:grid-cols-2" data-testid="suggestions">
            {SUGGESTIONS.map(({ title, detail, prompt, icon: Icon }) => (
              <button
                key={title}
                type="button"
                onClick={() => { onSelectSuggestion(prompt); }}
                className="group flex items-start gap-3 rounded-2xl border border-border bg-card px-4 py-3.5 text-left shadow-2xs transition-colors hover:border-primary/40 hover:bg-primary/5"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary transition-colors group-hover:bg-primary/15" aria-hidden="true">
                  <Icon size={17} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm leading-snug font-medium">{title}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={parentRef}
        onScroll={handleScroll}
        data-testid="chat-scroll"
        className="scrollbar-thin relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
        role="log"
        aria-label="Conversation"
      >
        <div ref={innerRef} style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const index = virtualRow.index;
            const isEarlierRow = index < leading;
            const item = isEarlierRow ? undefined : items[index - leading];
            const isFooterRow = !isEarlierRow && item === undefined;
            return (
              <div
                key={virtualRow.key}
                data-index={index}
                ref={virtualizer.measureElement}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${String(virtualRow.start)}px)`,
                }}
              >
                {isEarlierRow ? (
                  <div className="mx-auto flex w-full max-w-3xl justify-center px-4 py-2.5 sm:px-6">
                    <button
                      type="button"
                      onClick={handleLoadEarlier}
                      disabled={isLoadingEarlier}
                      data-testid="load-earlier"
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-medium shadow-2xs transition-colors hover:bg-muted disabled:cursor-wait disabled:opacity-70"
                    >
                      {isLoadingEarlier ? (
                        <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <History size={13} aria-hidden="true" />
                      )}
                      {isLoadingEarlier ? 'Loading earlier messages…' : 'Load earlier messages'}
                    </button>
                  </div>
                ) : isFooterRow ? (
                  <div className="mx-auto w-full max-w-3xl px-4 py-2.5 sm:px-6">{footer}</div>
                ) : (
                  <div className="mx-auto w-full max-w-3xl px-4 py-2.5 sm:px-6">
                    {item ? renderChatItem(item, { conversationId }) : null}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {showJump ? (
        <button
          type="button"
          onClick={jumpToLatest}
          data-testid="jump-to-latest"
          className="ev-fade-up absolute bottom-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium shadow-lg transition-colors hover:bg-muted"
        >
          <ArrowDown size={13} aria-hidden="true" /> Jump to latest
        </button>
      ) : null}
    </div>
  );
}
