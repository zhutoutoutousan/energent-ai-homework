import { Activity, Copy, FlaskConical, RefreshCw, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { cn } from '../../lib/cn';
import { copyText } from '../../lib/clipboard';
import { formatDuration } from '../../lib/format';
import { agentVitals } from '../../metrics';
import { runController } from '../run/runController';

const HUD_ENABLED = import.meta.env.DEV || import.meta.env.VITE_ENABLE_PERF_HUD === '1';

const EVENT_TONE: Record<string, string> = {
  task_submit: 'text-sky-500',
  task_echo_paint: 'text-emerald-500',
  task_first_progress_paint: 'text-emerald-500',
  run_started: 'text-sky-500',
  stream_disconnect: 'text-amber-500',
  stream_reconnect: 'text-emerald-500',
  run_resume_synced: 'text-violet-500',
  run_terminal: 'text-sky-500',
  run_stalled: 'text-destructive',
  web_vitals: 'text-muted-foreground',
};

function eventDetail(event: ReturnType<typeof agentVitals.getEvents>[number]): string {
  const parts: string[] = [];
  if (typeof event.duration_ms === 'number') parts.push(formatDuration(event.duration_ms));
  if (typeof event.metric === 'string') {
    parts.push(`${event.metric}${typeof event.value === 'number' ? `=${Math.round(event.value * 100) / 100}` : ''}`);
  }
  if (typeof event.outcome === 'string') parts.push(event.outcome);
  if (typeof event.attempt === 'number') parts.push(`attempt ${String(event.attempt)}`);
  if (typeof event.frames === 'number') parts.push(`${String(event.frames)} frames`);
  if (typeof event.run_id === 'string') parts.push(event.run_id.slice(0, 12));
  else if (typeof event.submit_id === 'string') parts.push(event.submit_id.slice(0, 12));
  return parts.join(' · ');
}

/**
 * Dev-only performance HUD (Part 1.1 instrumentation): live summary of the
 * agent-vitals events plus the raw event log. Hidden in production builds.
 */
export function PerfHud() {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState(() => [...agentVitals.getEvents()]);
  const [copied, setCopied] = useState(false);

  useEffect(() => agentVitals.subscribe(() => { setEvents([...agentVitals.getEvents()]); }), []);

  const summary = agentVitals.getSummary();
  const activeRunIds = useMemo(() => {
    const active = new Set<string>();
    for (const event of events) {
      const id = typeof event.run_id === 'string' ? event.run_id : null;
      if (!id) continue;
      if (event.name === 'run_started') active.add(id);
      if (event.name === 'run_terminal') active.delete(id);
    }
    return [...active];
  }, [events]);
  const latest = useMemo(() => events.slice(-40).reverse(), [events]);

  if (!HUD_ENABLED) return null;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => { setOpen(true); }}
        data-testid="perf-hud-trigger"
        aria-label="Open performance HUD"
        className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-1.5 rounded-full border border-border bg-card/95 px-3 py-1.5 text-[11px] font-medium text-muted-foreground shadow-lg backdrop-blur transition-colors hover:text-foreground"
      >
        <Activity size={12} className="text-primary" aria-hidden="true" /> Perf HUD
        {summary.runActive ? <span className="ev-pulse-dot h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" /> : null}
      </button>
    );
  }

  return (
    <section
      data-testid="perf-hud"
      aria-label="Performance HUD"
      className="ev-fade-up fixed bottom-4 left-4 z-40 flex max-h-[74dvh] w-[min(440px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
    >
      <header className="flex items-center gap-2 border-b border-border px-3.5 py-2.5">
        <FlaskConical size={14} className="text-primary" aria-hidden="true" />
        <h2 className="font-outfit text-[13px] font-semibold tracking-tight">Agent vitals · dev HUD</h2>
        <span className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              void copyText(JSON.stringify(agentVitals.getEvents(), null, 2)).then((ok) => {
                if (!ok) return;
                setCopied(true);
                window.setTimeout(() => { setCopied(false); }, 1500);
              });
            }}
            title="Copy raw events as JSON"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-border px-2 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Copy size={11} aria-hidden="true" /> {copied ? 'Copied' : 'Copy JSON'}
          </button>
          <button
            type="button"
            onClick={() => { setOpen(false); }}
            aria-label="Close performance HUD"
            className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </span>
      </header>

      <div className="grid grid-cols-4 gap-2 border-b border-border px-3.5 py-3 text-center">
        {[
          { label: 'TTFP', value: summary.ttfpMs !== null ? formatDuration(summary.ttfpMs) : '—' },
          { label: 'Echo paint', value: summary.echoMs !== null ? formatDuration(summary.echoMs) : '—' },
          {
            label: 'INP',
            value: summary.inpMs !== null ? `${String(Math.round(summary.inpMs))} ms` : '—',
            hint: summary.inpRating ?? undefined,
          },
          { label: 'LCP', value: summary.lcpMs !== null ? formatDuration(summary.lcpMs) : '—' },
        ].map((cell) => (
          <div key={cell.label} className="rounded-lg bg-muted/50 px-1.5 py-2">
            <p className="text-[10px] tracking-wide text-muted-foreground uppercase">{cell.label}</p>
            <p className="mt-0.5 font-mono text-[13px] font-medium tabular-nums" data-testid={`hud-${cell.label.toLowerCase().replace(' ', '-')}`}>
              {cell.value}
            </p>
            {cell.hint ? <p className="text-[10px] text-muted-foreground">{cell.hint}</p> : null}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border px-3.5 py-2 text-[11px] text-muted-foreground">
        <span>
          runs <span className="font-mono text-foreground">{summary.runsStarted}</span>
        </span>
        <span>
          disc <span className="font-mono text-foreground">{summary.disconnects}</span>
        </span>
        <span>
          reconn <span className="font-mono text-foreground">{summary.reconnects}</span>
        </span>
        <span>
          stalls <span className="font-mono text-foreground">{summary.stalls}</span>
        </span>
        <span>
          resyncs <span className="font-mono text-foreground">{summary.resyncs.length}</span>
        </span>
        <span>
          terminal <span className="font-mono text-foreground">{summary.terminals.success + summary.terminals.failed + summary.terminals.cancelled}</span>
        </span>
        <span className="ml-auto">
          active runs <span className="font-mono text-foreground">{activeRunIds.length}</span>
        </span>
        <button
          type="button"
          disabled={activeRunIds.length === 0}
          onClick={() => {
            const first = activeRunIds[0];
            if (first) runController.reconnectNow(first);
          }}
          title="Drop the current stream and resume from the server snapshot"
          className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
        >
          <RefreshCw size={10} aria-hidden="true" /> Force reconnect
        </button>
      </div>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
        {latest.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-muted-foreground">No events yet — send a task to start measuring.</p>
        ) : (
          <ul className="space-y-0.5 font-mono text-[10.5px] leading-relaxed" data-testid="hud-event-log">
            {latest.map((event, index) => (
              <li key={`${String(event.ts)}-${String(index)}`} className="flex items-baseline gap-2 rounded px-1.5 py-0.5 hover:bg-muted/60">
                <span className="w-[4.2rem] shrink-0 text-right tabular-nums text-muted-foreground/70">
                  {(event.ts - agentVitals.timeOrigin).toFixed(0)}ms
                </span>
                <span className={cn('shrink-0 font-semibold', EVENT_TONE[event.name] ?? 'text-foreground')}>{event.name}</span>
                <span className="min-w-0 truncate text-muted-foreground">{eventDetail(event)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
