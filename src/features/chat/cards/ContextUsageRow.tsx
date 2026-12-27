import { Gauge } from 'lucide-react';
import type { ContextUsageItem } from '../../events/timelineTypes';

const TOKEN_FORMAT = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export function ContextUsageRow({ item }: { item: ContextUsageItem }) {
  const ratio = item.maxTokens > 0 ? Math.min(1, item.totalTokens / item.maxTokens) : 0;
  const percent = Math.round(ratio * 100);
  const parts: string[] = [];
  if (typeof item.inputTokens === 'number') parts.push(`input ${TOKEN_FORMAT.format(item.inputTokens)}`);
  if (typeof item.outputTokens === 'number') parts.push(`output ${TOKEN_FORMAT.format(item.outputTokens)}`);
  if (typeof item.cacheReadTokens === 'number') parts.push(`cache read ${TOKEN_FORMAT.format(item.cacheReadTokens)}`);

  return (
    <div
      data-testid="context-usage"
      className="flex items-center gap-2.5 rounded-xl border border-border/60 bg-card/50 px-3 py-2 text-xs text-muted-foreground"
      title={parts.join(' · ')}
    >
      <Gauge size={13} className="shrink-0 text-muted-foreground/80" aria-hidden="true" />
      <span className="shrink-0 font-medium text-foreground/80">Context</span>
      <span className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <span
          className={ratio >= 0.85 ? 'block h-full rounded-full bg-destructive' : ratio >= 0.6 ? 'block h-full rounded-full bg-warning' : 'block h-full rounded-full bg-primary'}
          style={{ width: `${String(Math.max(percent, 2))}%` }}
        />
      </span>
      <span className="shrink-0 font-mono text-[11px] tabular-nums">
        {TOKEN_FORMAT.format(item.totalTokens)} / {TOKEN_FORMAT.format(item.maxTokens)}
      </span>
      <span className="sr-only">{percent}% of context used.</span>
    </div>
  );
}
