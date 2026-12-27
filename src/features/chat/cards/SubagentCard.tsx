import { Bot, CheckCircle2, ChevronDown, Loader2, XCircle } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { ApiError } from '../../../api/client';
import { useSubagentEvents } from '../../../api/queries';
import { cn } from '../../../lib/cn';
import { formatDuration } from '../../../lib/format';
import { buildTimeline } from '../../events/timelineBuilder';
import type { SubagentItem, SubagentStatus } from '../../events/timelineTypes';
import { renderChatItem } from '../renderChatItem';

const STATUS_META: Record<SubagentStatus, { label: string; badge: string; icon: typeof Bot }> = {
  running: { label: 'Running', badge: 'bg-primary/15 text-primary', icon: Loader2 },
  done: { label: 'Completed', badge: 'bg-success/15 text-success', icon: CheckCircle2 },
  failed: { label: 'Failed', badge: 'bg-destructive/15 text-destructive', icon: XCircle },
};

interface SubagentCardProps {
  item: SubagentItem;
  conversationId: string;
  /** Nested sub-agents inside a sub-agent transcript render as a static row. */
  compact?: boolean;
}

/**
 * Sub-agent card: name + role + live status, with its step transcript loaded
 * lazily on first expand (`GET api/v1/shared/:conv/subagents/:call_id/messages`).
 */
export function SubagentCard({ item, conversationId, compact = false }: SubagentCardProps) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const meta = STATUS_META[item.status];
  const StatusIcon = meta.icon;

  const stepsQuery = useSubagentEvents(conversationId, item.callId, expanded && !compact && conversationId.length > 0);
  const steps = useMemo(() => {
    if (!expanded || !stepsQuery.data) return null;
    return buildTimeline(stepsQuery.data);
  }, [expanded, stepsQuery.data]);

  const subtitle = [item.role ?? 'Sub-agent', typeof item.durationMs === 'number' ? formatDuration(item.durationMs) : null]
    .filter((part): part is string => part !== null)
    .join(' · ');

  return (
    <section
      data-testid="subagent-card"
      data-subagent-id={item.callId}
      data-status={item.status}
      data-compact={compact ? 'true' : 'false'}
      className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xs"
    >
      <button
        type="button"
        onClick={() => {
          if (!compact) setExpanded((value) => !value);
        }}
        aria-expanded={compact ? undefined : expanded}
        aria-controls={compact ? undefined : panelId}
        data-testid={compact ? 'subagent-row' : 'subagent-toggle'}
        disabled={compact}
        className={cn(
          'flex w-full items-center gap-3 px-4 py-3 text-left transition-colors',
          compact ? 'cursor-default' : 'hover:bg-muted/50',
        )}
      >
        <span
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet-500/15 to-primary/15 text-violet-500"
          aria-hidden="true"
        >
          <Bot size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="truncate font-outfit text-sm font-semibold tracking-tight">{item.name}</span>
            {item.role ? (
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{item.role}</span>
            ) : null}
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{subtitle}</span>
        </span>
        <span className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium', meta.badge)}>
          <StatusIcon size={12} className={item.status === 'running' ? 'animate-spin' : undefined} aria-hidden="true" />
          {meta.label}
        </span>
        {compact ? null : (
          <ChevronDown
            size={16}
            className={cn('shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')}
            aria-hidden="true"
          />
        )}
      </button>

      {item.summary ? (
        <p className="-mt-1 px-4 pb-3.5 text-[13px] leading-relaxed text-muted-foreground">{item.summary}</p>
      ) : null}

      {expanded && !compact ? (
        <div id={panelId} data-testid="subagent-steps" className="border-t border-border/70 bg-muted/25 px-4 py-3.5">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Sub-agent steps</p>
            <span className="truncate font-mono text-[10px] text-muted-foreground/80">
              loaded on demand · GET api/v1/shared/…/subagents/{item.callId}/messages
            </span>
          </div>

          {conversationId.length === 0 ? (
            <p className="text-xs text-muted-foreground">Steps are unavailable without a conversation id.</p>
          ) : stepsQuery.isLoading ? (
            <div className="space-y-2.5" role="status" aria-label="Loading sub-agent steps">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-center gap-3">
                  <span className="ev-skeleton h-4 w-4 shrink-0 rounded-full" />
                  <span className="ev-skeleton h-3.5" style={{ width: `${String(55 + row * 12)}%` }} />
                </div>
              ))}
            </div>
          ) : stepsQuery.isError ? (
            <div
              role="alert"
              data-testid="subagent-error"
              className="flex flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3.5 py-3 text-sm"
            >
              <span className="font-medium text-destructive">Could not load steps</span>
              <span className="text-xs text-muted-foreground">
                {stepsQuery.error instanceof Error ? stepsQuery.error.message : 'Unknown error'}
              </span>
              {stepsQuery.error instanceof ApiError && stepsQuery.error.status === 404 ? (
                <span className="text-xs text-muted-foreground">
                  Only shared history runs keep sub-agent transcripts — live and draft tasks do not store them on the server.
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    void stepsQuery.refetch();
                  }}
                  className="w-fit rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium hover:bg-muted"
                >
                  Retry
                </button>
              )}
            </div>
          ) : steps && steps.length > 0 ? (
            <div className="space-y-2" data-testid="subagent-transcript">
              {steps.map((step) => (
                <div key={step.id}>{renderChatItem(step, { conversationId, compact: true })}</div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No steps recorded for this sub-agent.</p>
          )}
        </div>
      ) : null}
    </section>
  );
}
