import { ChevronRight, Loader2, Menu, PanelRight, WifiOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useConversations } from '../../api/queries';
import { cn } from '../../lib/cn';
import { useRunStore } from '../run/runStore';
import { describeRunProgress } from '../run/streamReducer';
import { ThemeCycleButton } from './ThemeToggle';

interface TopBarProps {
  conversationId: string | null;
  detailsOpen: boolean;
  onToggleDetails: () => void;
  onOpenSidebar: () => void;
}

export function TopBar({ conversationId, detailsOpen, onToggleDetails, onOpenSidebar }: TopBarProps) {
  const { data } = useConversations();
  const conversation = conversationId ? data?.find((item) => item.id === conversationId) : undefined;

  const activeRunId = useRunStore((state) =>
    conversationId ? (state.activeByConversation[conversationId] ?? null) : null,
  );
  const activeRun = useRunStore((state) => (activeRunId ? state.runs[activeRunId] : undefined));
  const connectionStatus = useRunStore((state) => (activeRunId ? state.connections[activeRunId]?.status : undefined));

  const running = activeRun?.status === 'running';
  const firstUserMessage = activeRun?.items.find((item) => item.type === 'user');
  const fallbackTitle =
    firstUserMessage?.type === 'user' && firstUserMessage.text.length > 0
      ? firstUserMessage.text.slice(0, 60)
      : conversationId
        ? 'Task'
        : 'New task';
  const title = conversation?.title ?? fallbackTitle;
  const progressLabel = activeRun ? (activeRun.pending ? 'Starting…' : describeRunProgress(activeRun.items)) : 'Starting…';

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border/70 bg-background/85 px-3 backdrop-blur sm:px-4">
      <button
        type="button"
        onClick={onOpenSidebar}
        aria-label="Open sidebar"
        data-testid="open-sidebar"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
      >
        <Menu size={17} aria-hidden="true" />
      </button>

      <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
        <Link to="/" className="hidden shrink-0 rounded-md px-1.5 py-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:inline">
          Tasks
        </Link>
        <ChevronRight size={13} className="hidden shrink-0 text-muted-foreground/60 sm:block" aria-hidden="true" />
        <h1 className="min-w-0 truncate font-outfit text-[15px] font-semibold tracking-tight" data-testid="topbar-title">
          {title}
        </h1>
      </nav>

      <div className="flex shrink-0 items-center gap-2">
        {running && connectionStatus === 'stalled' ? (
          <span
            data-testid="topbar-status"
            data-status="stalled"
            className="inline-flex items-center gap-1.5 rounded-full border border-warning/40 bg-warning/10 px-2.5 py-1 text-[11px] font-medium text-warning-foreground"
          >
            <WifiOff size={12} aria-hidden="true" /> Stalled
          </span>
        ) : running && connectionStatus === 'reconnecting' ? (
          <span
            data-testid="topbar-status"
            data-status="reconnecting"
            className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/5 px-2.5 py-1 text-[11px] font-medium text-primary"
          >
            <Loader2 size={12} className="animate-spin" aria-hidden="true" /> Reconnecting…
          </span>
        ) : running ? (
          <span
            data-testid="topbar-status"
            data-status="running"
            className="inline-flex max-w-[180px] items-center gap-1.5 rounded-full border border-primary/25 bg-primary/8 px-2.5 py-1 text-[11px] font-medium text-primary sm:max-w-[260px]"
            title={progressLabel}
          >
            <span className="ev-pulse-dot h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
            <span className="truncate">{progressLabel}</span>
          </span>
        ) : null}

        <ThemeCycleButton />
        <button
          type="button"
          onClick={onToggleDetails}
          aria-pressed={detailsOpen}
          aria-label="Toggle details panel"
          data-testid="details-toggle"
          className={cn(
            'inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors',
            detailsOpen
              ? 'border-primary/35 bg-primary/10 text-primary'
              : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
        >
          <PanelRight size={14} aria-hidden="true" />
          <span className="hidden sm:inline">Details</span>
        </button>
      </div>
    </header>
  );
}
