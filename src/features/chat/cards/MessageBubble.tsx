import { Sparkles } from 'lucide-react';
import { cn } from '../../../lib/cn';
import { formatTime } from '../../../lib/format';
import type { AssistantItem, UserItem } from '../../events/timelineTypes';
import { Markdown } from '../Markdown';

export function MessageBubble({ item }: { item: UserItem | AssistantItem }) {
  const time = item.createdAt ? formatTime(item.createdAt) : '';

  if (item.type === 'user') {
    const pending = item.pending === true;
    return (
      <article
        data-testid="message-user"
        data-item-id={item.id}
        data-pending={pending ? 'true' : 'false'}
        className="ev-fade-up flex flex-col items-end gap-1"
      >
        <div
          className={cn(
            'max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-[0.9375rem] leading-relaxed text-primary-foreground shadow-2xs transition-opacity',
            pending && 'opacity-80',
          )}
        >
          {item.text}
        </div>
        <span className="pr-1 text-[11px] text-muted-foreground">
          You{time ? ` · ${time}` : ''}
          {pending ? ' · sending…' : ''}
        </span>
      </article>
    );
  }

  const streaming = item.streaming === true;
  return (
    <article
      data-testid="message-agent"
      data-item-id={item.id}
      data-streaming={streaming ? 'true' : 'false'}
      className="ev-fade-up flex gap-3"
      aria-busy={streaming}
    >
      <div
        className="mt-0.5 hidden h-7 w-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-primary to-violet-500 text-white shadow-2xs sm:grid"
        aria-hidden="true"
      >
        <Sparkles size={14} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2 text-xs">
          <span className="font-outfit font-semibold tracking-tight text-foreground">Energent</span>
          {streaming ? (
            <span className="inline-flex items-center gap-1.5 text-primary">
              <span className="ev-pulse-dot h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
              writing
            </span>
          ) : null}
          {time ? <span className="text-muted-foreground">{time}</span> : null}
        </div>
        <div className="rounded-2xl rounded-tl-md border border-border/70 bg-card px-4 py-3 shadow-2xs">
          {item.text.length > 0 ? (
            <Markdown content={item.text} className={streaming ? 'ev-caret' : undefined} />
          ) : (
            <div className="flex items-center gap-1.5 py-1" aria-label="Waiting for the agent's response">
              <span className="ev-pulse-dot h-1.5 w-1.5 rounded-full bg-muted-foreground/70" />
              <span className="ev-pulse-dot h-1.5 w-1.5 rounded-full bg-muted-foreground/70 [animation-delay:150ms]" />
              <span className="ev-pulse-dot h-1.5 w-1.5 rounded-full bg-muted-foreground/70 [animation-delay:300ms]" />
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
