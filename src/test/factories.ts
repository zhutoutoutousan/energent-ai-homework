import type { ConversationSummary, MessagesPage, WireEvent } from '../api/types';
import type {
  AssistantItem,
  CompactingItem,
  ContextUsageItem,
  DeliverableFile,
  ErrorItem,
  FileItem,
  PlanItem,
  PlanStep,
  QuestionItem,
  QuestionSpec,
  SubagentItem,
  ThinkingItem,
  TimelineItem,
  ToolItem,
  UserItem,
} from '../features/events/timelineTypes';
import type { RunState } from '../features/run/streamReducer';

/** Builds a wire event with the defaults the zod schema would produce. */
export function wireEvent(partial: Partial<WireEvent> & { type: string }): WireEvent {
  return {
    type: partial.type,
    text: partial.text ?? '',
    action: partial.action,
    tool_use_id: partial.tool_use_id,
    message_id: partial.message_id ?? '',
    ...partial,
  };
}

export function messagesPage(
  events: readonly WireEvent[],
  options: {
    nextCursor?: string | null;
    newerCursor?: string | null;
    hasMore?: boolean;
    hasMoreNewer?: boolean;
    anchorMessageId?: string | null;
  } = {},
): MessagesPage {
  return {
    events: [...events],
    next_cursor: options.nextCursor ?? null,
    newer_cursor: options.newerCursor ?? null,
    has_more: options.hasMore ?? false,
    has_more_newer: options.hasMoreNewer ?? false,
    anchor_message_id: options.anchorMessageId ?? null,
  };
}

export function conversation(id: string, title: string): ConversationSummary {
  return { id, title };
}

export function userItem(overrides: Partial<UserItem> & { id: string }): UserItem {
  return {
    id: overrides.id,
    type: 'user',
    text: overrides.text ?? 'Hello',
    ...(overrides.pending !== undefined ? { pending: overrides.pending } : {}),
    ...(overrides.createdAt !== undefined ? { createdAt: overrides.createdAt } : {}),
  };
}

export function assistantItem(overrides: Partial<AssistantItem> & { id: string }): AssistantItem {
  return {
    id: overrides.id,
    type: 'assistant',
    text: overrides.text ?? 'Hi there',
    ...(overrides.streaming !== undefined ? { streaming: overrides.streaming } : {}),
    ...(overrides.createdAt !== undefined ? { createdAt: overrides.createdAt } : {}),
  };
}

export function thinkingItem(overrides: Partial<ThinkingItem> & { id: string }): ThinkingItem {
  return {
    id: overrides.id,
    type: 'thinking',
    text: overrides.text ?? 'Let me think about this.',
    ...(overrides.createdAt !== undefined ? { createdAt: overrides.createdAt } : {}),
  };
}

export function toolItem(overrides: Partial<ToolItem> & { id: string }): ToolItem {
  return {
    id: overrides.id,
    type: 'tool',
    action: overrides.action ?? 'command',
    label: overrides.label ?? 'Running command',
    status: overrides.status ?? 'running',
    ...(overrides.resultText !== undefined ? { resultText: overrides.resultText } : {}),
    ...(overrides.command !== undefined ? { command: overrides.command } : {}),
    ...(overrides.output !== undefined ? { output: overrides.output } : {}),
    ...(overrides.paths !== undefined ? { paths: overrides.paths } : {}),
    ...(overrides.url !== undefined ? { url: overrides.url } : {}),
    ...(overrides.detail !== undefined ? { detail: overrides.detail } : {}),
    ...(overrides.toolUseId !== undefined ? { toolUseId: overrides.toolUseId } : {}),
    ...(overrides.durationMs !== undefined ? { durationMs: overrides.durationMs } : {}),
    ...(overrides.createdAt !== undefined ? { createdAt: overrides.createdAt } : {}),
  };
}

export function planStep(overrides: Partial<PlanStep> & { id: string; title: string }): PlanStep {
  return {
    id: overrides.id,
    title: overrides.title,
    status: overrides.status ?? 'pending',
    ...(overrides.priority !== undefined ? { priority: overrides.priority } : {}),
  };
}

export function planItem(
  overrides: Partial<Omit<PlanItem, 'steps'>> & { id: string; steps: PlanStep[] },
): PlanItem {
  return {
    id: overrides.id,
    type: 'plan',
    title: overrides.title ?? 'Task list',
    steps: overrides.steps,
    allCompleted: overrides.allCompleted ?? overrides.steps.every((step) => step.status === 'done'),
    ...(overrides.createdAt !== undefined ? { createdAt: overrides.createdAt } : {}),
  };
}

export function questionSpec(overrides: Partial<QuestionSpec> & { question: string }): QuestionSpec {
  return {
    question: overrides.question,
    multiSelect: overrides.multiSelect ?? false,
    options: overrides.options ?? [],
    ...(overrides.header !== undefined ? { header: overrides.header } : {}),
  };
}

export function questionItem(
  overrides: Partial<Omit<QuestionItem, 'questions'>> & { id: string; questions: QuestionSpec[] },
): QuestionItem {
  return {
    id: overrides.id,
    type: 'question',
    title: overrides.title ?? 'Question',
    questions: overrides.questions,
    ...(overrides.answers !== undefined ? { answers: overrides.answers } : {}),
    ...(overrides.createdAt !== undefined ? { createdAt: overrides.createdAt } : {}),
  };
}

export function subagentItem(overrides: Partial<SubagentItem> & { id: string }): SubagentItem {
  return {
    id: overrides.id,
    type: 'subagent',
    callId: overrides.callId ?? 'call_1',
    name: overrides.name ?? 'CAD designer',
    status: overrides.status ?? 'running',
    ...(overrides.role !== undefined ? { role: overrides.role } : {}),
    ...(overrides.summary !== undefined ? { summary: overrides.summary } : {}),
    ...(overrides.durationMs !== undefined ? { durationMs: overrides.durationMs } : {}),
    ...(overrides.createdAt !== undefined ? { createdAt: overrides.createdAt } : {}),
  };
}

export function deliverableFile(overrides: Partial<DeliverableFile> & { id: string; name: string }): DeliverableFile {
  return {
    id: overrides.id,
    name: overrides.name,
    path: overrides.path ?? `/outputs/${overrides.name}`,
    url: overrides.url ?? `https://cdn.example.test/files/${overrides.name}`,
    kind: overrides.kind ?? 'png',
    ...(overrides.description !== undefined ? { description: overrides.description } : {}),
  };
}

export function fileItem(overrides: Partial<Omit<FileItem, 'file'>> & { id: string; file: DeliverableFile }): FileItem {
  return {
    id: overrides.id,
    type: 'file',
    file: overrides.file,
    ...(overrides.createdAt !== undefined ? { createdAt: overrides.createdAt } : {}),
  };
}

export function errorItem(overrides: Partial<ErrorItem> & { id: string }): ErrorItem {
  return {
    id: overrides.id,
    type: 'error',
    title: overrides.title ?? 'Run stopped with an error',
    message: overrides.message ?? 'Something went wrong.',
    ...(overrides.code !== undefined ? { code: overrides.code } : {}),
    ...(overrides.retryable !== undefined ? { retryable: overrides.retryable } : {}),
    ...(overrides.createdAt !== undefined ? { createdAt: overrides.createdAt } : {}),
  };
}

export function contextUsageItem(
  overrides: Partial<ContextUsageItem> & { id: string; totalTokens: number; maxTokens: number },
): ContextUsageItem {
  return {
    id: overrides.id,
    type: 'context_usage',
    totalTokens: overrides.totalTokens,
    maxTokens: overrides.maxTokens,
    ...(overrides.inputTokens !== undefined ? { inputTokens: overrides.inputTokens } : {}),
    ...(overrides.outputTokens !== undefined ? { outputTokens: overrides.outputTokens } : {}),
    ...(overrides.cacheReadTokens !== undefined ? { cacheReadTokens: overrides.cacheReadTokens } : {}),
    ...(overrides.createdAt !== undefined ? { createdAt: overrides.createdAt } : {}),
  };
}

export function compactingItem(overrides: Partial<CompactingItem> & { id: string }): CompactingItem {
  return {
    id: overrides.id,
    type: 'compacting',
    ...(overrides.createdAt !== undefined ? { createdAt: overrides.createdAt } : {}),
  };
}

export interface RunOverrides {
  runId: string;
  conversationId?: string;
  submitId?: string;
  prompt?: string;
  scenario?: RunState['scenario'];
  status?: RunState['status'];
  lastEventId?: number;
  items?: TimelineItem[];
  error?: string | null;
  errorCode?: string | null;
  createdAt?: number;
  updatedAt?: number;
  terminalSeen?: boolean;
  pending?: boolean;
}

export function runState(overrides: RunOverrides): RunState {
  return {
    runId: overrides.runId,
    conversationId: overrides.conversationId ?? 'conv_1',
    submitId: overrides.submitId ?? 'sub_1',
    prompt: overrides.prompt ?? '',
    scenario: overrides.scenario ?? null,
    status: overrides.status ?? 'running',
    lastEventId: overrides.lastEventId ?? 0,
    buffer: {},
    items: overrides.items ?? [],
    error: overrides.error ?? null,
    errorCode: overrides.errorCode ?? null,
    createdAt: overrides.createdAt ?? 1_700_000_000_000,
    updatedAt: overrides.updatedAt ?? 1_700_000_000_000,
    terminalSeen: overrides.terminalSeen ?? false,
    pending: overrides.pending ?? false,
  };
}

/** Returns the first element of an array or throws — keeps tests free of non-null assertions. */
export function mustGet<T>(items: readonly T[], index: number, label = 'item'): T {
  const value = items.at(index);
  if (value === undefined) throw new Error(`Expected ${label} at index ${String(index)}`);
  return value;
}
