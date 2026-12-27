import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wireEventSchema } from '../api/types';
import { buildTimeline } from '../features/events/timelineBuilder';
import {
  DEMO_CONVERSATION_ID,
  DEMO_DELIVERABLE_FILE,
  DEMO_RUN_KEY,
  DEMO_SUBAGENT_CALL_ID,
  DEMO_TITLE,
  demoSyntheticFixtures,
} from './demoFixtures';

const BASE = '/energent-task-page/';
const EXPECTED_URL = `${BASE}${DEMO_DELIVERABLE_FILE}`;

interface ManifestShape {
  generatedAt: string;
  runs: {
    key: string;
    conversationId: string;
    title: string;
    eventCount: number;
    subagentCallIds: string[];
    models: string[];
  }[];
}

describe('demoSyntheticFixtures', () => {
  it('exposes one clearly-labelled synthetic run in the manifest', async () => {
    const manifest = (await Promise.resolve(demoSyntheticFixtures(BASE).manifest())) as ManifestShape;
    expect(manifest.runs).toHaveLength(1);
    const entry = manifest.runs[0];
    expect(entry).toMatchObject({
      key: DEMO_RUN_KEY,
      conversationId: DEMO_CONVERSATION_ID,
      title: DEMO_TITLE,
      subagentCallIds: [DEMO_SUBAGENT_CALL_ID],
      models: ['synthetic-demo-model'],
    });
    expect(entry?.title).toContain('synthetic demo');
    expect(entry?.eventCount).toBeGreaterThanOrEqual(15);
  });

  it('resolves run lookups by conversation id, run key or any id to the demo run', async () => {
    const fixtures = demoSyntheticFixtures(BASE);
    for (const id of [DEMO_CONVERSATION_ID, DEMO_RUN_KEY, 'anything']) {
      const run = await Promise.resolve(fixtures.run(id));
      expect(run?.key).toBe(DEMO_RUN_KEY);
      expect(run?.conversationId).toBe(DEMO_CONVERSATION_ID);
      expect(run?.events.length).toBeGreaterThanOrEqual(15);
      expect(run?.index).toMatchObject({ total: run?.events.length, eventCount: run?.events.length });
    }
  });

  it('validates every synthetic event against the wire event schema', async () => {
    const run = await Promise.resolve(demoSyntheticFixtures(BASE).run(DEMO_CONVERSATION_ID));
    expect(run).toBeDefined();
    const events = run?.events ?? [];
    expect(events.length).toBeGreaterThanOrEqual(15);
    expect(events.length).toBeLessThanOrEqual(25);
    for (const event of events) {
      expect(() => wireEventSchema.parse(event)).not.toThrow();
    }
    const types = new Set(events.map((event) => (event as { type?: unknown }).type));
    for (const expected of ['user', 'thinking', 'tool_action', 'tool_result', 'assistant', 'context_usage']) {
      expect(types).toContain(expected);
    }
    expect(types).not.toContain('task_ended');
    expect(types).not.toContain('text_delta');
  });

  it('renders the demo run into the showcase cards (plan, sub-agent, assistant, file, context)', async () => {
    const run = await Promise.resolve(demoSyntheticFixtures(BASE).run(DEMO_RUN_KEY));
    const events = (run?.events ?? []).map((event) => wireEventSchema.parse(event));
    const items = buildTimeline(events);
    const byType = (type: string) => items.find((item) => item.type === type);

    expect(byType('user')).toBeDefined();
    expect(byType('thinking')).toBeDefined();
    expect(byType('plan')).toBeDefined();
    expect(byType('assistant')).toBeDefined();
    expect(byType('context_usage')).toBeDefined();
    expect(byType('subagent')).toMatchObject({ callId: DEMO_SUBAGENT_CALL_ID, status: 'done', role: 'Research' });
    expect(byType('file')).toMatchObject({
      file: {
        name: 'revenue-summary.md',
        path: 'reports/revenue-summary.md',
        url: EXPECTED_URL,
        kind: 'md',
      },
    });
  });

  it('serves the synthetic sub-agent events and nothing for unknown calls', async () => {
    const run = await Promise.resolve(demoSyntheticFixtures(BASE).run(DEMO_CONVERSATION_ID));
    const subagent = run?.subagent;
    expect(subagent).toBeDefined();
    const events = (await Promise.resolve(subagent?.(DEMO_SUBAGENT_CALL_ID))) ?? [];
    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(events.length).toBeLessThanOrEqual(4);
    for (const event of events) {
      expect(() => wireEventSchema.parse(event)).not.toThrow();
    }
    expect(await Promise.resolve(subagent?.('call_unknown'))).toBeUndefined();
  });

  it('builds deliverable URLs relative to the deploy base', async () => {
    const urlFor = async (base: string) => {
      const run = await Promise.resolve(demoSyntheticFixtures(base).run(DEMO_RUN_KEY));
      const items = buildTimeline((run?.events ?? []).map((event) => wireEventSchema.parse(event)));
      const file = items.find((item) => item.type === 'file');
      return file?.type === 'file' ? file.file.url : undefined;
    };
    expect(await urlFor('/energent-task-page/')).toBe('/energent-task-page/demo/files/revenue-summary.md');
    expect(await urlFor('/repo')).toBe('/repo/demo/files/revenue-summary.md');
    expect(await urlFor('/')).toBe('/demo/files/revenue-summary.md');
  });

  it('ships the synthetic deliverable file with public/demo/files', () => {
    const filePath = `${process.cwd()}/public/${DEMO_DELIVERABLE_FILE}`;
    expect(existsSync(filePath)).toBe(true);
    const content = readFileSync(filePath, 'utf8');
    expect(content).toContain('SYNTHETIC DEMO');
  });

  it('contains no UUID-like ids and no task_ended event (the backend appends it)', async () => {
    const fixtures = demoSyntheticFixtures(BASE);
    const run = await Promise.resolve(fixtures.run(DEMO_RUN_KEY));
    const serialized = JSON.stringify({ manifest: await Promise.resolve(fixtures.manifest()), run });
    expect(serialized).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    expect(serialized).not.toContain('task_ended');
  });
});
