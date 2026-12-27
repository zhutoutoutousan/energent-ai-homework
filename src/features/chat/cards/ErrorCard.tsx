import { AlertTriangle, RotateCw } from 'lucide-react';
import type { ErrorItem } from '../../events/timelineTypes';

interface ErrorCardProps {
  item: ErrorItem;
  onRetry?: () => void;
}

export function ErrorCard({ item, onRetry }: ErrorCardProps) {
  return (
    <section
      role="alert"
      data-testid="error-card"
      data-error-code={item.code ?? ''}
      className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 shadow-2xs"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-destructive/15 text-destructive" aria-hidden="true">
          <AlertTriangle size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-destructive">{item.title}</h3>
          <p className="mt-1 text-sm leading-relaxed text-foreground/90">{item.message}</p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {item.code ? (
              <code className="rounded bg-destructive/10 px-1.5 py-0.5 font-mono text-[11px] text-destructive">{item.code}</code>
            ) : null}
            {item.retryable && onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium shadow-2xs transition-colors hover:bg-muted"
              >
                <RotateCw size={12} aria-hidden="true" /> Retry
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
