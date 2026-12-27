import { z } from 'zod';
import type { PlanStep, PlanStepStatus, QuestionSpec } from './timelineTypes';

/* ---------------------------------------------------------------------------
 * Lenient parsers for the `visualization` payload on tool_result events.
 * Unknown visualization types/shapes return null and are ignored by the UI.
 * ------------------------------------------------------------------------- */

const planVizSchema = z.object({
  type: z.literal('plan'),
  plan: z.array(
    z.object({
      id: z.union([z.string(), z.number()]).nullish(),
      content: z.string(),
      priority: z.string().nullish(),
      status: z.string().nullish(),
    }),
  ),
  all_completed: z.boolean().nullish(),
});

const questionVizSchema = z.object({
  type: z.literal('question'),
  questions: z.array(
    z.object({
      header: z.string().nullish(),
      question: z.string(),
      multi_select: z.boolean().nullish(),
      options: z
        .array(
          z.object({
            label: z.string(),
            description: z.string().nullish(),
          }),
        )
        .nullish(),
    }),
  ),
});

const fileVizSchema = z.object({
  type: z.literal('file'),
  original_path: z.string(),
  url: z.string(),
});

const filesVizSchema = z.object({
  type: z.literal('files'),
  paths: z.array(z.string()),
  text: z.string().nullish(),
});

const textVizSchema = z.object({
  type: z.literal('text'),
  text: z.string(),
});

const commandVizSchema = z.object({
  type: z.literal('command'),
  command: z.string().nullish(),
  output: z.string().nullish(),
  status: z.string().nullish(),
});

export type ParsedVisualization =
  | { kind: 'plan'; steps: PlanStep[]; allCompleted: boolean }
  | { kind: 'question'; questions: QuestionSpec[] }
  | { kind: 'file'; path: string; url: string }
  | { kind: 'files'; paths: string[]; text: string | undefined }
  | { kind: 'text'; text: string }
  | { kind: 'command'; command: string | undefined; output: string | undefined; status: string | undefined };

export function mapPlanStatus(status: string | null | undefined): PlanStepStatus {
  switch ((status ?? '').toLowerCase()) {
    case 'completed':
    case 'complete':
    case 'done':
      return 'done';
    case 'in_progress':
    case 'active':
    case 'running':
      return 'active';
    case 'failed':
    case 'blocked':
    case 'cancelled':
      return 'failed';
    default:
      return 'pending';
  }
}

export function parseVisualization(value: unknown): ParsedVisualization | null {
  if (typeof value !== 'object' || value === null) return null;

  const plan = planVizSchema.safeParse(value);
  if (plan.success) {
    const steps: PlanStep[] = plan.data.plan.map((entry, index) => ({
      id: entry.id === null || entry.id === undefined ? String(index + 1) : String(entry.id),
      title: entry.content,
      status: mapPlanStatus(entry.status),
      ...(entry.priority ? { priority: entry.priority } : {}),
    }));
    return {
      kind: 'plan',
      steps,
      allCompleted: plan.data.all_completed ?? (steps.length > 0 && steps.every((step) => step.status === 'done')),
    };
  }

  const question = questionVizSchema.safeParse(value);
  if (question.success) {
    const questions: QuestionSpec[] = question.data.questions.map((entry) => ({
      question: entry.question,
      multiSelect: entry.multi_select === true,
      options: (entry.options ?? []).map((option) => ({
        label: option.label,
        ...(option.description ? { description: option.description } : {}),
      })),
      ...(entry.header ? { header: entry.header } : {}),
    }));
    return { kind: 'question', questions };
  }

  const file = fileVizSchema.safeParse(value);
  if (file.success) return { kind: 'file', path: file.data.original_path, url: file.data.url };

  const files = filesVizSchema.safeParse(value);
  if (files.success) return { kind: 'files', paths: files.data.paths, text: files.data.text ?? undefined };

  const text = textVizSchema.safeParse(value);
  if (text.success) return { kind: 'text', text: text.data.text };

  const command = commandVizSchema.safeParse(value);
  if (command.success) {
    return {
      kind: 'command',
      command: command.data.command ?? undefined,
      output: command.data.output ?? undefined,
      status: command.data.status ?? undefined,
    };
  }

  return null;
}
