import { z } from 'zod';

/* ---------------------------------------------------------------------------
 * Wire schemas for the official Energent API contract (ground truth §8).
 * Everything that crosses the network is validated here; the event stream is
 * deliberately lenient about unknown event types/actions/fields so new backend
 * additions never break rendering (the UI ignores what it does not know).
 * ------------------------------------------------------------------------- */

export const wireEventSchema = z
  .object({
    type: z.string().min(1),
    text: z
      .string()
      .nullish()
      .transform((value) => value ?? ''),
    action: z.string().nullish().transform((value) => value ?? undefined),
    tool_use_id: z.string().nullish().transform((value) => value ?? undefined),
    visualization: z.unknown().optional(),
    instructions: z.unknown().optional(),
    data: z.unknown().optional(),
    message_id: z.string().nullish().transform((value) => value ?? ''),
    message_role: z.string().optional(),
    timestamp: z.string().optional(),
    message_created_at: z.string().optional(),
  })
  .passthrough();
export type WireEvent = z.infer<typeof wireEventSchema>;

export const textDeltaSchema = z.object({
  type: z.literal('text_delta'),
  message_id: z.string().min(1),
  delta: z.string(),
});
export type TextDelta = z.infer<typeof textDeltaSchema>;

export const streamErrorSchema = z.object({
  type: z.literal('error'),
  code: z.string().optional(),
  message: z.string(),
  retryable: z.boolean().optional(),
});
export type StreamErrorPayload = z.infer<typeof streamErrorSchema>;

export const taskEndedSchema = z.object({ type: z.literal('task_ended') });
export type TaskEnded = z.infer<typeof taskEndedSchema>;

/* --- Conversations & history -------------------------------------------------- */

export const conversationSummarySchema = z.object({
  id: z.string().min(1),
  title: z.string(),
});
export type ConversationSummary = z.infer<typeof conversationSummarySchema>;

export const conversationsSchema = z.array(conversationSummarySchema);
export type Conversations = z.infer<typeof conversationsSchema>;

export const messagesPageSchema = z.object({
  events: z.array(wireEventSchema),
  next_cursor: z.string().nullish().transform((value) => value ?? null),
  newer_cursor: z.string().nullish().transform((value) => value ?? null),
  has_more: z.boolean(),
  has_more_newer: z.boolean().optional().default(false),
  anchor_message_id: z.string().nullish().transform((value) => value ?? null),
});
export type MessagesPage = z.infer<typeof messagesPageSchema>;

export const subagentEventsSchema = z.array(wireEventSchema);
export type SubagentEvents = z.infer<typeof subagentEventsSchema>;

/* --- Tasks (streaming runs) --------------------------------------------------- */

export const taskScenarioSchema = z.enum(['happy', 'slow_start', 'burst', 'tool_error', 'drop', 'long_history']);
export type TaskScenario = z.infer<typeof taskScenarioSchema>;

export const TASK_SCENARIOS = taskScenarioSchema.options;

export const createTaskRequestSchema = z.object({
  conversation_id: z.string().min(1).optional(),
  scenario: taskScenarioSchema.optional(),
});
export type CreateTaskRequest = z.infer<typeof createTaskRequestSchema>;

export const createTaskResponseSchema = z.object({
  task_id: z.string().min(1),
});
export type CreateTaskResponse = z.infer<typeof createTaskResponseSchema>;
