import { z } from 'zod';

/* ---------------------------------------------------------------------------
 * Timeline item model — the UI's view of the flat Energent event stream.
 * Derived purely from wire events (history + SSE); persisted run overlays are
 * validated with the same schemas on rehydrate.
 * ------------------------------------------------------------------------- */

export const fileKindSchema = z.enum(['step', '3mf', 'png', 'zip', 'csv', 'pdf', 'md', 'doc', 'sheet', 'other']);
export type FileKind = z.infer<typeof fileKindSchema>;

export const planStepStatusSchema = z.enum(['pending', 'active', 'done', 'failed']);
export type PlanStepStatus = z.infer<typeof planStepStatusSchema>;

export const planStepSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: planStepStatusSchema,
  priority: z.string().optional(),
});
export type PlanStep = z.infer<typeof planStepSchema>;

export const planItemSchema = z.object({
  id: z.string().min(1),
  type: z.literal('plan'),
  title: z.string(),
  steps: z.array(planStepSchema),
  allCompleted: z.boolean(),
  createdAt: z.string().optional(),
});
export type PlanItem = z.infer<typeof planItemSchema>;

export const questionOptionSchema = z.object({
  label: z.string(),
  description: z.string().optional(),
});
export type QuestionOption = z.infer<typeof questionOptionSchema>;

export const questionSpecSchema = z.object({
  header: z.string().optional(),
  question: z.string(),
  multiSelect: z.boolean(),
  options: z.array(questionOptionSchema),
});
export type QuestionSpec = z.infer<typeof questionSpecSchema>;

export const questionAnswerRecordSchema = z.object({
  question: z.string(),
  answers: z.array(z.string()),
});
export type QuestionAnswerRecord = z.infer<typeof questionAnswerRecordSchema>;

export const questionItemSchema = z.object({
  id: z.string().min(1),
  type: z.literal('question'),
  title: z.string(),
  questions: z.array(questionSpecSchema),
  answers: z.array(questionAnswerRecordSchema).optional(),
  createdAt: z.string().optional(),
});
export type QuestionItem = z.infer<typeof questionItemSchema>;

export const subagentStatusSchema = z.enum(['running', 'done', 'failed']);
export type SubagentStatus = z.infer<typeof subagentStatusSchema>;

export const subagentItemSchema = z.object({
  id: z.string().min(1),
  type: z.literal('subagent'),
  callId: z.string().min(1),
  name: z.string(),
  role: z.string().optional(),
  status: subagentStatusSchema,
  summary: z.string().optional(),
  durationMs: z.number().nonnegative().optional(),
  createdAt: z.string().optional(),
});
export type SubagentItem = z.infer<typeof subagentItemSchema>;

export const deliverableFileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  path: z.string(),
  url: z.string(),
  kind: fileKindSchema,
  description: z.string().optional(),
});
export type DeliverableFile = z.infer<typeof deliverableFileSchema>;

export const fileItemSchema = z.object({
  id: z.string().min(1),
  type: z.literal('file'),
  file: deliverableFileSchema,
  createdAt: z.string().optional(),
});
export type FileItem = z.infer<typeof fileItemSchema>;

export const toolStatusSchema = z.enum(['running', 'done', 'failed']);
export type ToolStatus = z.infer<typeof toolStatusSchema>;

export const toolItemSchema = z.object({
  id: z.string().min(1),
  type: z.literal('tool'),
  action: z.string(),
  label: z.string(),
  status: toolStatusSchema,
  resultText: z.string().optional(),
  command: z.string().optional(),
  output: z.string().optional(),
  paths: z.array(z.string()).optional(),
  url: z.string().optional(),
  detail: z.string().optional(),
  toolUseId: z.string().optional(),
  durationMs: z.number().nonnegative().optional(),
  createdAt: z.string().optional(),
});
export type ToolItem = z.infer<typeof toolItemSchema>;

export const userItemSchema = z.object({
  id: z.string().min(1),
  type: z.literal('user'),
  text: z.string(),
  pending: z.boolean().optional(),
  createdAt: z.string().optional(),
});
export type UserItem = z.infer<typeof userItemSchema>;

export const assistantItemSchema = z.object({
  id: z.string().min(1),
  type: z.literal('assistant'),
  text: z.string(),
  streaming: z.boolean().optional(),
  createdAt: z.string().optional(),
});
export type AssistantItem = z.infer<typeof assistantItemSchema>;

export const thinkingItemSchema = z.object({
  id: z.string().min(1),
  type: z.literal('thinking'),
  text: z.string(),
  createdAt: z.string().optional(),
});
export type ThinkingItem = z.infer<typeof thinkingItemSchema>;

export const errorItemSchema = z.object({
  id: z.string().min(1),
  type: z.literal('error'),
  title: z.string(),
  message: z.string(),
  code: z.string().optional(),
  retryable: z.boolean().optional(),
  createdAt: z.string().optional(),
});
export type ErrorItem = z.infer<typeof errorItemSchema>;

export const contextUsageItemSchema = z.object({
  id: z.string().min(1),
  type: z.literal('context_usage'),
  totalTokens: z.number().nonnegative(),
  maxTokens: z.number().nonnegative(),
  inputTokens: z.number().nonnegative().optional(),
  outputTokens: z.number().nonnegative().optional(),
  cacheReadTokens: z.number().nonnegative().optional(),
  createdAt: z.string().optional(),
});
export type ContextUsageItem = z.infer<typeof contextUsageItemSchema>;

export const compactingItemSchema = z.object({
  id: z.string().min(1),
  type: z.literal('compacting'),
  createdAt: z.string().optional(),
});
export type CompactingItem = z.infer<typeof compactingItemSchema>;

export const timelineItemSchema = z.discriminatedUnion('type', [
  userItemSchema,
  assistantItemSchema,
  thinkingItemSchema,
  toolItemSchema,
  planItemSchema,
  questionItemSchema,
  subagentItemSchema,
  fileItemSchema,
  errorItemSchema,
  contextUsageItemSchema,
  compactingItemSchema,
]);
export type TimelineItem = z.infer<typeof timelineItemSchema>;
export type TimelineItemType = TimelineItem['type'];
