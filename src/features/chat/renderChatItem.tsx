import type { ReactNode } from 'react';
import type { TimelineItem } from '../events/timelineTypes';
import { CompactingRow } from './cards/CompactingRow';
import { ContextUsageRow } from './cards/ContextUsageRow';
import { ErrorCard } from './cards/ErrorCard';
import { MessageBubble } from './cards/MessageBubble';
import { OutputFileCard } from './cards/OutputFileCard';
import { PlanCard } from './cards/PlanCard';
import { QuestionCard } from './cards/QuestionCard';
import { ReasoningBlock } from './cards/ReasoningBlock';
import { SubagentCard } from './cards/SubagentCard';
import { ToolActivityRow } from './cards/ToolActivityRow';

export interface RenderItemContext {
  /** Needed by sub-agent cards to lazily fetch their step transcript. */
  conversationId?: string;
  /** True inside a sub-agent transcript (nested sub-agents collapse to a row). */
  compact?: boolean;
}

export function renderChatItem(item: TimelineItem, context: RenderItemContext = {}): ReactNode {
  switch (item.type) {
    case 'user':
    case 'assistant':
      return <MessageBubble item={item} />;
    case 'thinking':
      return <ReasoningBlock item={item} />;
    case 'plan':
      return <PlanCard item={item} />;
    case 'question':
      return <QuestionCard item={item} />;
    case 'subagent':
      return (
        <SubagentCard
          item={item}
          conversationId={context.conversationId ?? ''}
          compact={context.compact === true}
        />
      );
    case 'file':
      return <OutputFileCard item={item} />;
    case 'tool':
      return <ToolActivityRow item={item} />;
    case 'error':
      return <ErrorCard item={item} />;
    case 'context_usage':
      return <ContextUsageRow item={item} />;
    case 'compacting':
      return <CompactingRow item={item} />;
  }
}
