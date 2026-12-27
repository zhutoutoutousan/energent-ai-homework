import { Minimize2 } from 'lucide-react';
import type { CompactingItem } from '../../events/timelineTypes';

export function CompactingRow({ item }: { item: CompactingItem }) {
  return (
    <div
      data-testid="compacting-row"
      data-item-id={item.id}
      className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground"
    >
      <Minimize2 size={13} className="shrink-0" aria-hidden="true" />
      <span>Conversation context compacted</span>
    </div>
  );
}
