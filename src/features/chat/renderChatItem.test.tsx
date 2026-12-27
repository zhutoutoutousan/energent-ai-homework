import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  assistantItem,
  compactingItem,
  contextUsageItem,
  deliverableFile,
  errorItem,
  fileItem,
  planItem,
  planStep,
  questionItem,
  questionSpec,
  subagentItem,
  thinkingItem,
  toolItem,
  userItem,
} from '../../test/factories';
import { renderWithProviders } from '../../test/render';
import type { TimelineItem } from '../events/timelineTypes';
import { renderChatItem } from './renderChatItem';

const cases: { name: string; item: TimelineItem; testId: string }[] = [
  { name: 'user', item: userItem({ id: 'u1', text: 'Hello' }), testId: 'message-user' },
  { name: 'assistant', item: assistantItem({ id: 'a1', text: 'Hi' }), testId: 'message-agent' },
  { name: 'thinking', item: thinkingItem({ id: 't1', text: 'hmm' }), testId: 'reasoning-block' },
  {
    name: 'plan',
    item: planItem({ id: 'p1', steps: [planStep({ id: 's1', title: 'Step', status: 'pending' })] }),
    testId: 'plan-card',
  },
  {
    name: 'question',
    item: questionItem({
      id: 'q1',
      questions: [questionSpec({ question: 'Pick', options: [{ label: 'A' }] })],
    }),
    testId: 'question-card',
  },
  { name: 'subagent', item: subagentItem({ id: 's1', callId: 'call_1' }), testId: 'subagent-card' },
  {
    name: 'file',
    item: fileItem({ id: 'f1', file: deliverableFile({ id: 'd1', name: 'render.png', kind: 'png' }) }),
    testId: 'file-card',
  },
  { name: 'tool', item: toolItem({ id: 'tool:1', label: 'Run' }), testId: 'tool-row' },
  { name: 'error', item: errorItem({ id: 'e1', message: 'Boom' }), testId: 'error-card' },
  {
    name: 'context_usage',
    item: contextUsageItem({ id: 'c1', totalTokens: 10, maxTokens: 100 }),
    testId: 'context-usage',
  },
  { name: 'compacting', item: compactingItem({ id: 'cm1' }), testId: 'compacting-row' },
];

describe('renderChatItem', () => {
  it.each(cases)('routes $name items to the matching card', ({ item, testId }) => {
    renderWithProviders(<div>{renderChatItem(item, { conversationId: 'conv_1' })}</div>);
    expect(screen.getByTestId(testId)).toBeInTheDocument();
  });

  it('renders a nested sub-agent compact when the compact flag is set', () => {
    renderWithProviders(
      <div>{renderChatItem(subagentItem({ id: 's2', callId: 'call_2' }), { conversationId: 'conv_1', compact: true })}</div>,
    );
    expect(screen.getByTestId('subagent-card')).toHaveAttribute('data-compact', 'true');
    expect(screen.getByTestId('subagent-row')).toBeInTheDocument();
    expect(screen.queryByTestId('subagent-toggle')).toBeNull();
  });

  it('uses an empty conversation id when no context is supplied', () => {
    renderWithProviders(<div>{renderChatItem(subagentItem({ id: 's3', callId: 'call_3' }))}</div>);
    expect(screen.getByTestId('subagent-card')).toHaveAttribute('data-compact', 'false');
    expect(screen.getByTestId('subagent-toggle')).toBeInTheDocument();
  });
});
