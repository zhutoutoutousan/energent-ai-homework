import { AlertCircle, Loader2, Plus, Search, Sparkles, X } from 'lucide-react';
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { useConversations } from '../../api/queries';
import type { ConversationSummary } from '../../api/types';
import { cn } from '../../lib/cn';
import { useRunStore } from '../run/runStore';
import { ThemeToggle } from './ThemeToggle';

interface SidebarProps {
  activeConversationId: string | null;
  open: boolean;
  onClose: () => void;
  onNavigate: () => void;
}

function ConversationRow({
  conversation,
  live,
  onNavigate,
}: {
  conversation: ConversationSummary;
  live: boolean;
  onNavigate: () => void;
}) {
  return (
    <NavLink
      to={`/tasks/${conversation.id}`}
      onClick={onNavigate}
      data-conv-link
      data-testid={`conversation-${conversation.id}`}
      className={({ isActive }) =>
        cn(
          'flex items-start gap-2 rounded-xl border px-3 py-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
          isActive
            ? 'border-primary/30 bg-sidebar-accent text-sidebar-accent-foreground shadow-2xs'
            : 'border-transparent hover:bg-sidebar-accent/70',
        )
      }
    >
      <span
        className={cn('mt-[5px] h-2 w-2 shrink-0 rounded-full', live ? 'animate-pulse bg-primary' : 'bg-muted-foreground/40')}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] leading-snug font-semibold">{conversation.title || 'Untitled task'}</span>
        <span className="mt-0.5 block truncate font-mono text-[10.5px] text-muted-foreground/80">{conversation.id}</span>
        {live ? (
          <span className="mt-1 inline-flex items-center gap-1 text-[10.5px] text-primary">
            <Loader2 size={10} className="animate-spin" aria-hidden="true" /> live in this tab
          </span>
        ) : null}
      </span>
    </NavLink>
  );
}

export function Sidebar({ activeConversationId, open, onClose, onNavigate }: SidebarProps) {
  const { data, isLoading, isError, error, refetch, isFetching } = useConversations();
  const activeByConversation = useRunStore((state) => state.activeByConversation);
  const runs = useRunStore((state) => state.runs);
  const [query, setQuery] = useState('');
  const navRef = useRef<HTMLElement>(null);

  const filtered = useMemo(() => {
    const conversations = data ?? [];
    const needle = query.trim().toLowerCase();
    if (!needle) return conversations;
    return conversations.filter((conversation) =>
      `${conversation.title} ${conversation.id}`.toLowerCase().includes(needle),
    );
  }, [data, query]);

  const isLive = (conversationId: string): boolean => {
    const runId = activeByConversation[conversationId];
    return runId ? runs[runId]?.status === 'running' : false;
  };

  const handleListKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const links = Array.from(navRef.current?.querySelectorAll<HTMLAnchorElement>('a[data-conv-link]') ?? []);
    if (links.length === 0) return;
    const currentIndex = links.findIndex((link) => link === document.activeElement);
    let next = currentIndex;
    if (event.key === 'ArrowDown') next = currentIndex < 0 ? 0 : Math.min(links.length - 1, currentIndex + 1);
    else if (event.key === 'ArrowUp') next = currentIndex <= 0 ? 0 : currentIndex - 1;
    else if (event.key === 'Home') next = 0;
    else next = links.length - 1;
    event.preventDefault();
    links[next]?.focus();
  };

  const errorText =
    error instanceof ApiError ? error.message : error instanceof Error ? error.message : 'Could not load tasks.';

  return (
    <>
      {open ? (
        <div
          className="fixed inset-0 z-30 bg-black/45 backdrop-blur-[2px] lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      ) : null}
      <aside
        data-testid="sidebar"
        aria-label="Tasks sidebar"
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-[292px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-transform duration-200 ease-out lg:static lg:z-auto lg:translate-x-0',
          open ? 'translate-x-0 shadow-2xl' : '-translate-x-full',
        )}
      >
        <div className="flex items-center gap-2.5 px-4 pt-4 pb-3">
          <Link
            to="/"
            onClick={onNavigate}
            className="flex min-w-0 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            aria-label="Energent home"
          >
            <span
              className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary via-primary to-violet-500 text-white shadow-sm shadow-primary/25"
              aria-hidden="true"
            >
              <Sparkles size={16} />
            </span>
            <span className="flex items-baseline gap-1.5">
              <span className="font-outfit text-[17px] font-bold tracking-tight">Energent</span>
              <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-primary uppercase">
                Task
              </span>
            </span>
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="ml-auto grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-sidebar-accent lg:hidden"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2.5 px-3 pb-3">
          <Link
            to="/"
            onClick={onNavigate}
            data-testid="new-task"
            className="flex items-center justify-center gap-2 rounded-xl bg-primary px-3 py-2.5 text-sm font-medium text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
          >
            <Plus size={16} aria-hidden="true" /> New task
          </Link>

          <div className="relative">
            <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => { setQuery(event.target.value); }}
              placeholder="Search tasks…"
              aria-label="Search tasks"
              data-testid="sidebar-search"
              className="h-9 w-full rounded-xl border border-border bg-background pr-8 pl-8.5 text-[13px] outline-none placeholder:text-muted-foreground/70 focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring/20"
            />
            {query ? (
              <button
                type="button"
                onClick={() => { setQuery(''); }}
                aria-label="Clear search"
                className="absolute top-1/2 right-2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-muted"
              >
                <X size={12} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {isLoading ? (
            <div className="space-y-2" role="status" aria-label="Loading tasks" data-testid="sidebar-skeleton">
              {[0, 1, 2, 3, 4].map((row) => (
                <div key={row} className="rounded-xl border border-transparent px-3 py-2.5">
                  <div className="ev-skeleton h-3.5 w-3/4" />
                  <div className="ev-skeleton mt-2 h-3 w-full" />
                  <div className="ev-skeleton mt-1.5 h-3 w-1/2" />
                </div>
              ))}
            </div>
          ) : isError && !data ? (
            <div
              role="alert"
              data-testid="sidebar-error"
              className="flex flex-col items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-5 text-center"
            >
              <AlertCircle size={18} className="text-destructive" aria-hidden="true" />
              <p className="text-sm font-medium">Could not load tasks</p>
              <p className="text-xs text-muted-foreground">{errorText}</p>
              <button
                type="button"
                onClick={() => {
                  void refetch();
                }}
                className="mt-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium hover:bg-muted"
              >
                Retry
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-3 py-8 text-center" data-testid="sidebar-empty">
              <p className="text-sm font-medium">{query ? 'No tasks match your search' : 'No tasks yet'}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {query ? 'Try a different keyword, or clear the search.' : 'Start a new task to see it listed here.'}
              </p>
              {query ? (
                <button
                  type="button"
                  onClick={() => { setQuery(''); }}
                  className="mt-3 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium hover:bg-muted"
                >
                  Clear search
                </button>
              ) : null}
            </div>
          ) : (
            <nav
              ref={navRef}
              aria-label="Conversation list"
              data-testid="conversation-list"
              onKeyDown={handleListKeyDown}
              className="space-y-1"
            >
              <p className="flex items-center justify-between px-2 pt-1 pb-1.5 text-[10.5px] font-semibold tracking-wider text-muted-foreground uppercase">
                <span>Tasks</span>
                <span className="font-normal normal-case">
                  {isFetching ? 'refreshing…' : `${String(filtered.length)} shown`}
                </span>
              </p>
              {filtered.map((conversation) => (
                <ConversationRow
                  key={conversation.id}
                  conversation={conversation}
                  live={isLive(conversation.id)}
                  onNavigate={onNavigate}
                />
              ))}
            </nav>
          )}
        </div>

        <div className="space-y-2.5 border-t border-sidebar-border px-3 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
              <span
                className={cn(
                  'h-1.5 w-1.5 shrink-0 rounded-full',
                  activeConversationId ? 'bg-primary' : 'bg-muted-foreground/40',
                )}
                aria-hidden="true"
              />
              <span className="truncate">Part 1.2 · official mock backend</span>
            </span>
          </div>
          <ThemeToggle className="w-full justify-between" />
        </div>
      </aside>
    </>
  );
}
