import { describe, expect, it } from 'vitest';
import { mapPlanStatus, parseVisualization } from './visualizations';

describe('mapPlanStatus', () => {
  it('maps completed synonyms to done', () => {
    expect(mapPlanStatus('completed')).toBe('done');
    expect(mapPlanStatus('complete')).toBe('done');
    expect(mapPlanStatus('done')).toBe('done');
    expect(mapPlanStatus('DONE')).toBe('done');
    expect(mapPlanStatus('Completed')).toBe('done');
  });

  it('maps active synonyms to active', () => {
    expect(mapPlanStatus('in_progress')).toBe('active');
    expect(mapPlanStatus('active')).toBe('active');
    expect(mapPlanStatus('running')).toBe('active');
    expect(mapPlanStatus('In_Progress')).toBe('active');
  });

  it('maps failure synonyms to failed', () => {
    expect(mapPlanStatus('failed')).toBe('failed');
    expect(mapPlanStatus('blocked')).toBe('failed');
    expect(mapPlanStatus('cancelled')).toBe('failed');
    expect(mapPlanStatus('BLOCKED')).toBe('failed');
  });

  it('defaults unknown, pending and missing statuses to pending', () => {
    expect(mapPlanStatus('pending')).toBe('pending');
    expect(mapPlanStatus('weird')).toBe('pending');
    expect(mapPlanStatus('')).toBe('pending');
    expect(mapPlanStatus(null)).toBe('pending');
    expect(mapPlanStatus(undefined)).toBe('pending');
    expect(mapPlanStatus(' done ')).toBe('pending');
  });
});

describe('parseVisualization', () => {
  it('returns null for non-object values', () => {
    expect(parseVisualization(null)).toBeNull();
    expect(parseVisualization(undefined)).toBeNull();
    expect(parseVisualization('plan')).toBeNull();
    expect(parseVisualization(42)).toBeNull();
    expect(parseVisualization([])).toBeNull();
    expect(parseVisualization({})).toBeNull();
  });

  it('parses plan visualizations with defaults and computed completion', () => {
    const parsed = parseVisualization({
      type: 'plan',
      plan: [
        { id: 'a', content: 'Research', priority: 'high', status: 'completed' },
        { id: 2, content: 'Build', status: 'in_progress' },
        { content: 'Test', status: 'failed', priority: null },
        { id: null, content: 'Ship' },
      ],
    });
    expect(parsed).toEqual({
      kind: 'plan',
      steps: [
        { id: 'a', title: 'Research', status: 'done', priority: 'high' },
        { id: '2', title: 'Build', status: 'active' },
        { id: '3', title: 'Test', status: 'failed' },
        { id: '4', title: 'Ship', status: 'pending' },
      ],
      allCompleted: false,
    });
  });

  it('computes allCompleted from step statuses and honors an explicit flag', () => {
    const allDone = parseVisualization({
      type: 'plan',
      plan: [
        { id: '1', content: 'A', status: 'done' },
        { id: '2', content: 'B', status: 'completed' },
      ],
    });
    expect(allDone).toMatchObject({ kind: 'plan', allCompleted: true });

    const explicitFalse = parseVisualization({
      type: 'plan',
      plan: [{ id: '1', content: 'A', status: 'done' }],
      all_completed: false,
    });
    expect(explicitFalse).toMatchObject({ kind: 'plan', allCompleted: false });

    const explicitTrue = parseVisualization({
      type: 'plan',
      plan: [{ id: '1', content: 'A', status: 'pending' }],
      all_completed: true,
    });
    expect(explicitTrue).toMatchObject({ kind: 'plan', allCompleted: true });

    const empty = parseVisualization({ type: 'plan', plan: [] });
    expect(empty).toEqual({ kind: 'plan', steps: [], allCompleted: false });
  });

  it('parses question visualizations with options and optional fields', () => {
    const parsed = parseVisualization({
      type: 'question',
      questions: [
        {
          header: 'Design',
          question: 'Pick a finish',
          multi_select: true,
          options: [
            { label: 'Matte', description: 'Soft look' },
            { label: 'Gloss' },
            { label: 'Raw', description: '' },
          ],
        },
        { question: 'Any notes?', header: '' },
      ],
    });
    expect(parsed).toEqual({
      kind: 'question',
      questions: [
        {
          header: 'Design',
          question: 'Pick a finish',
          multiSelect: true,
          options: [
            { label: 'Matte', description: 'Soft look' },
            { label: 'Gloss' },
            { label: 'Raw' },
          ],
        },
        { question: 'Any notes?', multiSelect: false, options: [] },
      ],
    });
  });

  it('parses file visualizations', () => {
    expect(parseVisualization({ type: 'file', original_path: '/out/box.step', url: 'https://cdn.example/box.step' })).toEqual({
      kind: 'file',
      path: '/out/box.step',
      url: 'https://cdn.example/box.step',
    });
    expect(parseVisualization({ type: 'file', original_path: '/out/box.step' })).toBeNull();
    expect(parseVisualization({ type: 'file', url: 'https://cdn.example/box.step' })).toBeNull();
  });

  it('parses files visualizations and normalises nullish text', () => {
    expect(parseVisualization({ type: 'files', paths: ['a.png', 'b.pdf'], text: 'list' })).toEqual({
      kind: 'files',
      paths: ['a.png', 'b.pdf'],
      text: 'list',
    });
    expect(parseVisualization({ type: 'files', paths: ['a.png'], text: null })).toEqual({
      kind: 'files',
      paths: ['a.png'],
      text: undefined,
    });
    expect(parseVisualization({ type: 'files', paths: [], })).toEqual({ kind: 'files', paths: [], text: undefined });
    expect(parseVisualization({ type: 'files', paths: [1] })).toBeNull();
  });

  it('parses text visualizations including empty strings', () => {
    expect(parseVisualization({ type: 'text', text: 'hello' })).toEqual({ kind: 'text', text: 'hello' });
    expect(parseVisualization({ type: 'text', text: '' })).toEqual({ kind: 'text', text: '' });
    expect(parseVisualization({ type: 'text' })).toBeNull();
    expect(parseVisualization({ type: 'text', text: 5 })).toBeNull();
  });

  it('parses command visualizations with optional fields', () => {
    expect(parseVisualization({ type: 'command', command: 'ls', output: 'a\nb', status: 'ok' })).toEqual({
      kind: 'command',
      command: 'ls',
      output: 'a\nb',
      status: 'ok',
    });
    expect(parseVisualization({ type: 'command' })).toEqual({
      kind: 'command',
      command: undefined,
      output: undefined,
      status: undefined,
    });
    expect(parseVisualization({ type: 'command', command: null, output: null, status: null })).toEqual({
      kind: 'command',
      command: undefined,
      output: undefined,
      status: undefined,
    });
    expect(parseVisualization({ type: 'command', output: 5 })).toBeNull();
  });

  it('returns null for unknown visualization types and malformed known shapes', () => {
    expect(parseVisualization({ type: 'chart', data: [1, 2] })).toBeNull();
    expect(parseVisualization({ type: 'plan', plan: 'nope' })).toBeNull();
    expect(parseVisualization({ type: 'plan', plan: [{ content: 5 }] })).toBeNull();
    expect(parseVisualization({ type: 'question', questions: [{ question: 5 }] })).toBeNull();
    expect(parseVisualization({ type: 'question', questions: [{ question: 'Q', options: [{ label: 1 }] }] })).toBeNull();
    expect(parseVisualization({ type: 'question' })).toBeNull();
  });

  it('ignores extra fields on valid payloads', () => {
    const parsed = parseVisualization({ type: 'text', text: 'x', extra: true });
    expect(parsed).toEqual({ kind: 'text', text: 'x' });
  });
});
