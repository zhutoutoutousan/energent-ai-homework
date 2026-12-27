import type { MockFixtures, MockFixtureRun } from '../../mock-backend.mjs';
import { normalizeBase } from '../app/basePath';

/* ---------------------------------------------------------------------------
 * SYNTHETIC demo fixtures for the sub-path (GitHub Pages) build.
 *
 * The real shared-run fixtures live upstream behind an API whose CORS only
 * allows the localhost app origin, and real shared-run data must never ship in
 * a public repo. So the sub-path build serves this small, clearly labelled
 * synthetic run instead. Every title, number and event below is invented for
 * the demo — nothing is copied from a real Energent run.
 * ------------------------------------------------------------------------- */

export const DEMO_CONVERSATION_ID = 'demo-synthetic-revenue';
export const DEMO_RUN_KEY = 'synthetic-revenue-review';
export const DEMO_TITLE = 'Sample: quarterly revenue review (synthetic demo)';
export const DEMO_SUBAGENT_CALL_ID = 'call_demo_1';
export const DEMO_DELIVERABLE_PATH = 'reports/revenue-summary.md';
export const DEMO_DELIVERABLE_FILE = 'demo/files/revenue-summary.md';

interface SyntheticEvent {
  type: string;
  [key: string]: unknown;
}

function at(timestamp: string): string {
  return `2026-01-15T09:00:${timestamp}Z`;
}

function demoRunEvents(fileUrl: string): SyntheticEvent[] {
  return [
    {
      type: 'user',
      text: 'Please review the synthetic quarterly revenue figures and prepare a short summary I can download.',
      message_id: 'demo_m1',
      timestamp: at('00'),
    },
    {
      type: 'thinking',
      text: 'SYNTHETIC demo: first map the invented figures, then delegate the trend check to a sub-agent.',
      message_id: 'demo_m2',
      timestamp: at('01'),
    },
    {
      type: 'tool_action',
      action: 'todo',
      text: 'Planning the revenue review',
      tool_use_id: 'call_todo_1',
      message_id: 'demo_m3',
      timestamp: at('02'),
    },
    {
      type: 'tool_result',
      action: 'todo_completed',
      tool_use_id: 'call_todo_1',
      message_id: 'demo_m3',
      timestamp: at('03'),
      visualization: {
        type: 'plan',
        plan: [
          { id: 'p1', content: 'Collect synthetic revenue figures', status: 'completed', priority: 'high' },
          { id: 'p2', content: 'Compare quarter-over-quarter growth', status: 'in_progress' },
          { id: 'p3', content: 'Write the summary deliverable', status: 'pending' },
        ],
        all_completed: false,
      },
    },
    {
      type: 'tool_action',
      action: 'read',
      text: 'Reading synthetic quarterly-revenue.csv',
      tool_use_id: 'call_read_1',
      message_id: 'demo_m4',
      timestamp: at('04'),
    },
    {
      type: 'tool_result',
      action: 'read_completed',
      tool_use_id: 'call_read_1',
      message_id: 'demo_m4',
      timestamp: at('05'),
      visualization: {
        type: 'text',
        text: 'SYNTHETIC demo dataset: Q1 100, Q2 108, Q3 121 (index points).',
      },
    },
    {
      type: 'tool_action',
      action: 'grep',
      text: 'Searching synthetic notes for margin context',
      tool_use_id: 'call_grep_1',
      message_id: 'demo_m4b',
      timestamp: at('06'),
    },
    {
      type: 'tool_result',
      action: 'grep_completed',
      tool_use_id: 'call_grep_1',
      message_id: 'demo_m4b',
      timestamp: at('07'),
      visualization: {
        type: 'text',
        text: 'SYNTHETIC demo notes: one match about a slight hardware margin dip.',
      },
    },
    {
      type: 'tool_action',
      action: 'agent',
      text: 'Launching Research agent: Revenue analyst (synthetic demo)',
      tool_use_id: DEMO_SUBAGENT_CALL_ID,
      message_id: 'demo_m5',
      timestamp: at('08'),
    },
    {
      type: 'tool_result',
      action: 'agent_completed',
      tool_use_id: DEMO_SUBAGENT_CALL_ID,
      message_id: 'demo_m5',
      timestamp: at('14'),
      visualization: {
        type: 'text',
        text: 'Synthetic sub-agent summary: Q3 revenue is up 12% versus Q2 and 21% versus Q1.',
      },
    },
    {
      type: 'assistant',
      message_id: 'demo_m6',
      timestamp: at('15'),
      text: [
        'Here is a **synthetic demo** summary of the quarterly revenue review:',
        '',
        '- **Q3 revenue:** 121 index points, up **12%** quarter over quarter and **21%** year to date.',
        '- **Fastest growing line:** subscription renewals (invented example data).',
        '- **Watch item:** hardware margin slipped slightly in the demo figures.',
        '',
        'The full write-up is attached below as a downloadable Markdown file. Every number in this conversation is fabricated for the demo.',
      ].join('\n'),
    },
    {
      type: 'tool_action',
      action: 'todo',
      text: 'Completing the task list',
      tool_use_id: 'call_todo_2',
      message_id: 'demo_m7',
      timestamp: at('16'),
    },
    {
      type: 'tool_result',
      action: 'todo_completed',
      tool_use_id: 'call_todo_2',
      message_id: 'demo_m7',
      timestamp: at('17'),
      visualization: {
        type: 'plan',
        plan: [
          { id: 'p1', content: 'Collect synthetic revenue figures', status: 'completed', priority: 'high' },
          { id: 'p2', content: 'Compare quarter-over-quarter growth', status: 'completed' },
          { id: 'p3', content: 'Write the summary deliverable', status: 'completed' },
        ],
        all_completed: true,
      },
    },
    {
      type: 'tool_action',
      action: 'present',
      text: 'Revenue summary (synthetic demo)',
      tool_use_id: 'call_present_1',
      message_id: 'demo_m8',
      timestamp: at('18'),
    },
    {
      type: 'tool_result',
      action: 'present_completed',
      tool_use_id: 'call_present_1',
      message_id: 'demo_m8',
      timestamp: at('19'),
      visualization: {
        type: 'file',
        original_path: DEMO_DELIVERABLE_PATH,
        url: fileUrl,
      },
    },
    {
      type: 'context_usage',
      message_id: 'demo_m9',
      timestamp: at('20'),
      data: {
        total_context_tokens: 18420,
        max_context_tokens: 200000,
        input_tokens: 12150,
        output_tokens: 2140,
        cache_read_input_tokens: 4130,
      },
    },
  ];
}

function demoSubagentEvents(): SyntheticEvent[] {
  return [
    {
      type: 'tool_action',
      action: 'read',
      text: 'Reading synthetic quarterly-revenue.csv',
      tool_use_id: 'call_sub_read_1',
      message_id: 'demo_sub_m1',
      timestamp: at('09'),
    },
    {
      type: 'tool_result',
      action: 'read_completed',
      tool_use_id: 'call_sub_read_1',
      message_id: 'demo_sub_m1',
      timestamp: at('11'),
      visualization: {
        type: 'text',
        text: 'SYNTHETIC rows: Q1 100, Q2 108, Q3 121 (index points).',
      },
    },
    {
      type: 'assistant',
      message_id: 'demo_sub_m2',
      timestamp: at('13'),
      text: 'Sub-agent (synthetic demo): revenue grew 8% from Q1 to Q2 and 12% from Q2 to Q3. Subscription renewals led the increase; hardware margin slipped 1 point.',
    },
  ];
}

/**
 * Builds a local, all-synthetic fixtures provider for `createHandlers()`.
 * Deliverable links are relative to the deploy `base` (e.g.
 * `/energent-task-page/demo/files/revenue-summary.md`) so they resolve on
 * GitHub Pages; the file ships from `public/demo/files/`.
 */
export function demoSyntheticFixtures(base: string): MockFixtures {
  const fileUrl = `${normalizeBase(base)}${DEMO_DELIVERABLE_FILE}`;
  const events = demoRunEvents(fileUrl);
  const subagentEvents = demoSubagentEvents();
  const generatedAt = at('00');

  const run: MockFixtureRun = {
    key: DEMO_RUN_KEY,
    shareId: DEMO_RUN_KEY,
    conversationId: DEMO_CONVERSATION_ID,
    title: DEMO_TITLE,
    meta: { generatedAt, synthetic: true },
    index: { total: events.length, messageCount: 10, eventCount: events.length },
    events,
    subagentCallIds: [DEMO_SUBAGENT_CALL_ID],
    subagent(callId: string) {
      return callId === DEMO_SUBAGENT_CALL_ID ? subagentEvents : undefined;
    },
  };

  return {
    manifest() {
      return {
        generatedAt,
        runs: [
          {
            key: run.key,
            shareId: run.shareId,
            conversationId: run.conversationId,
            title: run.title,
            messageCount: 10,
            eventCount: events.length,
            subagentCallIds: run.subagentCallIds,
            models: ['synthetic-demo-model'],
            label: 'synthetic demo',
          },
        ],
      };
    },
    // Single-run demo: every lookup (conversation id or run key) resolves here.
    run() {
      return run;
    },
  };
}
