import type { QuestionAnswerRecord } from './timelineTypes';

/* ---------------------------------------------------------------------------
 * Helpers for the `user` event text, which may embed:
 *   <system_instruction type="check_level">…</system_instruction>
 *   <question_answers tool_use_id="call_…">
 *     <qa index="0"><question>…</question><answer>…</answer></qa>
 *   </question_answers>
 * ------------------------------------------------------------------------- */

const SYSTEM_INSTRUCTION_RE = /<system_instruction\b[^>]*>[\s\S]*?<\/system_instruction>/gi;
const QUESTION_ANSWERS_RE = /<question_answers\b([^>]*)>([\s\S]*?)<\/question_answers>/gi;
const TOOL_USE_ID_ATTR_RE = /\btool_use_id\s*=\s*"([^"]+)"/i;
const QA_RE = /<qa\b[^>]*>([\s\S]*?)<\/qa>/gi;
const QUESTION_RE = /<question\b[^>]*>([\s\S]*?)<\/question>/i;
const ANSWER_RE = /<answer\b[^>]*>([\s\S]*?)<\/answer>/gi;

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Removes embedded system instructions from a user message's visible text. */
export function stripSystemInstructions(text: string): string {
  return text.replace(SYSTEM_INSTRUCTION_RE, '').trim();
}

export interface ParsedQuestionAnswers {
  toolUseId: string;
  answers: QuestionAnswerRecord[];
}

/** Extracts `<question_answers>` blocks from a user event's text. */
export function parseQuestionAnswers(text: string): ParsedQuestionAnswers[] {
  const results: ParsedQuestionAnswers[] = [];
  for (const block of text.matchAll(QUESTION_ANSWERS_RE)) {
    const attrs = block[1] ?? '';
    const body = block[2] ?? '';
    const toolUseId = TOOL_USE_ID_ATTR_RE.exec(attrs)?.[1] ?? '';
    const answers: QuestionAnswerRecord[] = [];
    for (const qa of body.matchAll(QA_RE)) {
      const inner = qa[1] ?? '';
      const question = QUESTION_RE.exec(inner)?.[1];
      if (question === undefined) continue;
      const values: string[] = [];
      for (const answer of inner.matchAll(ANSWER_RE)) {
        const value = decodeEntities((answer[1] ?? '').trim());
        if (value.length > 0) values.push(value);
      }
      answers.push({ question: decodeEntities(question.trim()), answers: values });
    }
    results.push({ toolUseId: decodeEntities(toolUseId), answers });
  }
  return results;
}

/** Visible text of a user event: strips both system instructions and answer blocks. */
export function visibleUserText(text: string): string {
  return text
    .replace(QUESTION_ANSWERS_RE, '')
    .replace(SYSTEM_INSTRUCTION_RE, '')
    .trim();
}

export function isQuestionAnswerEvent(text: string): boolean {
  return /<question_answers\b/i.test(text);
}
