import { AlertTriangle, Ban, RotateCw } from 'lucide-react';
import { formatDuration } from '../../lib/format';
import type { RunState } from '../run/streamReducer';

interface RunOutcomeNoticeProps {
  run: RunState;
  onRetry: () => void;
}

/** Terminal run card shown at the end of the timeline for failed / cancelled runs. */
export function RunOutcomeNotice({ run, onRetry }: RunOutcomeNoticeProps) {
  if (run.status === 'failed') {
    const interrupted = run.errorCode === 'task_lost';
    return (
      <section
        role="alert"
        data-testid="run-outcome"
        data-status="failed"
        data-error-code={run.errorCode ?? ''}
        className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 shadow-2xs"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-destructive/15 text-destructive" aria-hidden="true">
            <AlertTriangle size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-destructive">{interrupted ? 'Run interrupted' : 'Run failed'}</h3>
            <p className="mt-1 text-sm leading-relaxed text-foreground/90">{run.error ?? 'The agent stopped before finishing.'}</p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onRetry}
                data-testid="retry-run"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium shadow-2xs transition-colors hover:bg-muted"
              >
                <RotateCw size={12} aria-hidden="true" /> Retry
              </button>
              {run.errorCode ? (
                <code className="rounded bg-destructive/10 px-1.5 py-0.5 font-mono text-[11px] text-destructive">
                  {run.errorCode}
                </code>
              ) : null}
              <span className="text-[11px] text-muted-foreground">
                Ended after {formatDuration(Math.max(0, run.updatedAt - run.createdAt))}
              </span>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (run.status === 'cancelled') {
    return (
      <section
        data-testid="run-outcome"
        data-status="cancelled"
        className="rounded-2xl border border-border bg-muted/40 p-4 shadow-2xs"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground" aria-hidden="true">
            <Ban size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold">Run stopped</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              You stopped this run before it finished. Everything streamed so far is kept.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onRetry}
                data-testid="retry-run"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium shadow-2xs transition-colors hover:bg-muted"
              >
                <RotateCw size={12} aria-hidden="true" /> Run again
              </button>
              <span className="text-[11px] text-muted-foreground">
                Stopped after {formatDuration(Math.max(0, run.updatedAt - run.createdAt))}
              </span>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return null;
}
