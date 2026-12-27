import { Activity, Bot, CircleDot, FolderDown, Gauge, PanelRightClose, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { formatDuration, formatElapsed, formatTime } from '../../lib/format';
import { agentVitals } from '../../metrics';
import type { DeliverableFile, SubagentItem } from '../events/timelineTypes';
import { useConversationTimeline } from '../chat/useConversationTimeline';
import { FilePreviewDialog } from '../files/FilePreviewDialog';
import { KIND_META } from '../files/kindMeta';
import { useRunStore } from '../run/runStore';
import { describeRunProgress } from '../run/streamReducer';

interface DetailsPanelProps {
  conversationId: string | null;
  open: boolean;
  onClose: () => void;
}

const CONNECTION_LABEL: Record<string, string> = {
  idle: 'Idle',
  connecting: 'Connecting',
  open: 'Streaming',
  reconnecting: 'Reconnecting',
  stalled: 'Stalled',
  closed: 'Closed',
};

function StatusPill({ tone, children }: { tone: 'success' | 'danger' | 'primary' | 'muted' | 'warning'; children: ReactNode }) {
  const tones: Record<string, string> = {
    success: 'bg-success/15 text-success',
    danger: 'bg-destructive/15 text-destructive',
    primary: 'bg-primary/15 text-primary',
    warning: 'bg-warning/15 text-warning-foreground',
    muted: 'bg-muted text-muted-foreground',
  };
  return <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium', tones[tone])}>{children}</span>;
}

export function DetailsPanel({ conversationId, open, onClose }: DetailsPanelProps) {
  const { items, activeConnection, lastRun } = useConversationTimeline(open ? conversationId : null);
  const activeRunId = useRunStore((state) =>
    open && conversationId ? (state.activeByConversation[conversationId] ?? null) : null,
  );
  const activeRun = useRunStore((state) => (activeRunId ? state.runs[activeRunId] : undefined)) ?? null;
  const [previewFile, setPreviewFile] = useState<DeliverableFile | null>(null);
  const [, setVitalsTick] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!open) return;
    return agentVitals.subscribe(() => {
      setVitalsTick((tick) => tick + 1);
    });
  }, [open]);

  const runIsActive = activeRun?.status === 'running';
  useEffect(() => {
    if (!open || !runIsActive) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => { setNowMs(Date.now()); }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [open, runIsActive, activeRun?.runId]);

  const summary = agentVitals.getSummary();
  const files: DeliverableFile[] = [];
  const subagents: SubagentItem[] = [];
  for (const item of items) {
    if (item.type === 'file') files.push(item.file);
    else if (item.type === 'subagent') subagents.push(item);
  }

  const shownRun = activeRun ?? lastRun;
  const statusTone =
    shownRun?.status === 'success'
      ? 'success'
      : shownRun?.status === 'failed'
        ? 'danger'
        : shownRun?.status === 'cancelled'
          ? 'muted'
          : 'primary';
  const statusLabel =
    shownRun?.status === 'success'
      ? 'Completed'
      : shownRun?.status === 'failed'
        ? 'Failed'
        : shownRun?.status === 'cancelled'
          ? 'Stopped'
          : shownRun?.pending === true
            ? 'Starting'
            : 'Running';
  const shownProgress = shownRun?.status === 'running' && !shownRun.pending
    ? describeRunProgress(shownRun.items)
    : null;

  const body = (
    <>
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border/70 px-4">
        <Gauge size={16} className="text-primary" aria-hidden="true" />
        <h2 className="font-outfit text-sm font-semibold tracking-tight">Run details</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details panel"
          className="ml-auto grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <PanelRightClose size={15} className="hidden lg:block" aria-hidden="true" />
          <X size={16} className="lg:hidden" aria-hidden="true" />
        </button>
      </header>

      <div className="scrollbar-thin min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        <section aria-label="Run status" className="rounded-xl border border-border/70 bg-card p-3.5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Run</h3>
            {shownRun ? <StatusPill tone={statusTone}>{statusLabel}</StatusPill> : <StatusPill tone="muted">No run</StatusPill>}
          </div>
          {shownRun ? (
            <>
              <p className="mt-2.5 text-sm font-medium" data-testid="details-run-label">
                {shownRun.status === 'running'
                  ? (shownProgress ?? 'Starting the agent…')
                  : shownRun.status === 'failed'
                    ? (shownRun.error ?? 'Run failed')
                    : shownRun.status === 'cancelled'
                      ? 'Run stopped by you'
                      : 'Run completed'}
              </p>
              <dl className="mt-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Elapsed</dt>
                  <dd className="font-mono tabular-nums" data-testid="details-elapsed">
                    {shownRun.status === 'running'
                      ? formatElapsed(Math.max(0, nowMs - shownRun.createdAt))
                      : formatDuration(Math.max(0, shownRun.updatedAt - shownRun.createdAt))}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Stream</dt>
                  <dd className="inline-flex items-center gap-1.5">
                    <CircleDot
                      size={11}
                      className={cn(
                        activeConnection?.status === 'open'
                          ? 'text-success'
                          : activeConnection?.status === 'stalled'
                            ? 'text-warning-foreground'
                            : 'text-muted-foreground',
                      )}
                      aria-hidden="true"
                    />
                    {activeConnection ? (CONNECTION_LABEL[activeConnection.status] ?? activeConnection.status) : 'Closed'}
                    {activeConnection?.resynced && activeConnection.status === 'open' ? ' · resynced' : ''}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Started</dt>
                  <dd className="font-mono">{formatTime(new Date(shownRun.createdAt).toISOString())}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Last event applied</dt>
                  <dd className="font-mono tabular-nums" data-testid="details-last-seq">
                    event #{shownRun.lastEventId}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Timeline items</dt>
                  <dd className="font-mono tabular-nums" data-testid="details-item-count">
                    {shownRun.items.length}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="shrink-0 text-muted-foreground">Run id</dt>
                  <dd className="truncate font-mono text-[10.5px] text-muted-foreground" title={shownRun.runId}>
                    {shownRun.runId}
                  </dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              No live run in this tab. Send a message below to start one — progress streams over SSE and resumes from the
              last applied event id.
            </p>
          )}
        </section>

        <section aria-label="Deliverables" className="rounded-xl border border-border/70 bg-card p-3.5 shadow-2xs">
          <div className="flex items-center gap-2">
            <FolderDown size={13} className="text-primary" aria-hidden="true" />
            <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Deliverables</h3>
            <span className="ml-auto text-[11px] text-muted-foreground">{files.length}</span>
          </div>
          {files.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">No output files in this conversation yet.</p>
          ) : (
            <ul className="mt-2.5 space-y-1.5">
              {files.map((file) => {
                const meta = KIND_META[file.kind];
                const Icon = meta.icon;
                return (
                  <li key={file.id}>
                    <button
                      type="button"
                      onClick={() => { setPreviewFile(file); }}
                      title={`Open ${file.name}`}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted"
                    >
                      <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-lg', meta.tint)} aria-hidden="true">
                        <Icon size={14} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium">{file.name}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {meta.label}
                          {file.description ? ` · ${file.description}` : ''}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-label="Sub-agents" className="rounded-xl border border-border/70 bg-card p-3.5 shadow-2xs">
          <div className="flex items-center gap-2">
            <Bot size={13} className="text-violet-500" aria-hidden="true" />
            <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Sub-agents</h3>
            <span className="ml-auto text-[11px] text-muted-foreground">{subagents.length}</span>
          </div>
          {subagents.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">No sub-agents in this conversation.</p>
          ) : (
            <ul className="mt-2.5 space-y-1.5">
              {subagents.map((agent) => (
                <li key={agent.id} className="flex items-center gap-2 rounded-lg px-1 py-1">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-violet-500/12 text-violet-500" aria-hidden="true">
                    <Bot size={14} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{agent.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">{agent.role ?? 'Sub-agent'}</span>
                  </span>
                  <StatusPill tone={agent.status === 'done' ? 'success' : agent.status === 'failed' ? 'danger' : 'primary'}>
                    {agent.status === 'done' ? 'Done' : agent.status === 'failed' ? 'Failed' : 'Running'}
                  </StatusPill>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Telemetry" className="rounded-xl border border-border/70 bg-card p-3.5 shadow-2xs" data-testid="details-telemetry">
          <div className="flex items-center gap-2">
            <Activity size={13} className="text-primary" aria-hidden="true" />
            <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Telemetry</h3>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs">
            <div>
              <dt className="text-muted-foreground">First progress</dt>
              <dd className="mt-0.5 font-mono tabular-nums">{summary.ttfpMs !== null ? formatDuration(summary.ttfpMs) : '—'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Echo paint</dt>
              <dd className="mt-0.5 font-mono tabular-nums" data-testid="details-echo-paint">
                {summary.echoMs !== null ? formatDuration(summary.echoMs) : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">INP (run window)</dt>
              <dd className="mt-0.5 font-mono tabular-nums">
                {summary.inpMs !== null ? `${String(Math.round(summary.inpMs))} ms` : '—'}
                {summary.inpRating ? <span className="ml-1 text-[10px] text-muted-foreground">({summary.inpRating})</span> : null}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">LCP</dt>
              <dd className="mt-0.5 font-mono tabular-nums">{summary.lcpMs !== null ? formatDuration(summary.lcpMs) : '—'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">CLS</dt>
              <dd className="mt-0.5 font-mono tabular-nums">{summary.cls !== null ? summary.cls.toFixed(3) : '—'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Resyncs / stalls</dt>
              <dd className="mt-0.5 font-mono tabular-nums">
                {summary.resyncs.length} / {summary.stalls}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Reconnects</dt>
              <dd className="mt-0.5 font-mono tabular-nums">{summary.reconnects}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Runs started</dt>
              <dd className="mt-0.5 font-mono tabular-nums">{summary.runsStarted}</dd>
            </div>
          </dl>
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            Local lab measurements only. Open the perf HUD (bottom-left) for the raw event log — events fire as{' '}
            <code className="rounded bg-muted px-1 font-mono">agent-vitals</code> window events.
          </p>
        </section>
      </div>
    </>
  );

  if (!open) return null;

  return (
    <>
      <aside
        data-testid="details-panel"
        aria-label="Run details"
        className="hidden w-[336px] shrink-0 flex-col border-l border-border/70 bg-card/40 lg:flex"
      >
        {body}
      </aside>

      <div className="fixed inset-0 z-40 lg:hidden">
        <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px]" onClick={onClose} aria-hidden="true" />
        <aside
          data-testid="details-panel-mobile"
          aria-label="Run details"
          className="ev-fade-up absolute inset-y-0 right-0 flex w-[min(360px,92vw)] flex-col border-l border-border bg-background shadow-2xl"
        >
          {body}
        </aside>
      </div>

      {previewFile ? <FilePreviewDialog file={previewFile} onClose={() => { setPreviewFile(null); }} /> : null}
    </>
  );
}
