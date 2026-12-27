import { Brain, ChevronDown } from 'lucide-react';
import type { ThinkingItem } from '../../events/timelineTypes';

export function ReasoningBlock({ item }: { item: ThinkingItem }) {
  return (
    <details
      data-testid="reasoning-block"
      className="group rounded-xl border border-border/70 bg-card/60 shadow-2xs"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
        <Brain size={15} className="text-violet-500" aria-hidden="true" />
        <span>Thinking</span>
        <span className="truncate text-xs font-normal text-muted-foreground/80">{item.text.length} chars</span>
        <ChevronDown size={15} className="ml-auto shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="border-t border-border/60 px-3.5 py-3 text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
        {item.text}
      </div>
    </details>
  );
}
