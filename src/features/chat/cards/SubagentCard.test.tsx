import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deferred, errorResponse, FetchRouter, jsonResponse } from '../../../test/fetch';
import { subagentItem, wireEvent } from '../../../test/factories';
import { renderWithProviders } from '../../../test/render';
import { useRunStore } from '../../run/runStore';
import { SubagentCard } from './SubagentCard';

const SUBAGENT_PATH = '/api/v1/shared/conv_1/subagents/call_77/messages';

let router: FetchRouter;

beforeEach(() => {
  localStorage.clear();
  useRunStore.getState().resetAll();
  router = new FetchRouter().install();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SubagentCard', () => {
  it('renders status pills for running, done and failed sub-agents', () => {
    renderWithProviders(
      <>
        <SubagentCard item={subagentItem({ id: 's1', callId: 'call_1', status: 'running' })} conversationId="conv_1" />
        <SubagentCard item={subagentItem({ id: 's2', callId: 'call_2', status: 'done' })} conversationId="conv_1" />
        <SubagentCard item={subagentItem({ id: 's3', callId: 'call_3', status: 'failed' })} conversationId="conv_1" />
      </>,
    );
    const cards = screen.getAllByTestId('subagent-card');
    expect(cards).toHaveLength(3);
    const [running, done, failed] = cards;
    if (!running || !done || !failed) throw new Error('Expected three subagent cards');
    expect(running).toHaveAttribute('data-status', 'running');
    expect(within(running).getByText('Running')).toBeInTheDocument();
    expect(done).toHaveAttribute('data-status', 'done');
    expect(within(done).getByText('Completed')).toBeInTheDocument();
    expect(failed).toHaveAttribute('data-status', 'failed');
    expect(within(failed).getByText('Failed')).toBeInTheDocument();
  });

  it('shows role, duration and summary when present', () => {
    renderWithProviders(
      <SubagentCard
        item={subagentItem({
          id: 's2',
          callId: 'call_2',
          name: 'Mechanical designer',
          role: 'CAD',
          durationMs: 1500,
          summary: 'Designed the chassis.',
        })}
        conversationId="conv_1"
      />,
    );
    expect(screen.getAllByText('CAD').length).toBeGreaterThan(0);
    expect(screen.getByText('CAD · 1.5 s')).toBeInTheDocument();
    expect(screen.getByText('Designed the chassis.')).toBeInTheDocument();
    expect(screen.getByText('Mechanical designer')).toBeInTheDocument();
  });

  it('falls back to "Sub-agent" as subtitle when no role or duration exists', () => {
    renderWithProviders(
      <SubagentCard item={subagentItem({ id: 's3', callId: 'call_3', name: 'Helper' })} conversationId="conv_1" />,
    );
    expect(screen.getByText('Sub-agent')).toBeInTheDocument();
  });

  it('renders compact mode as a static disabled row with no toggle and no fetch', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <SubagentCard
        item={subagentItem({ id: 's4', callId: 'call_77', status: 'done' })}
        conversationId="conv_1"
        compact
      />,
    );
    const card = screen.getByTestId('subagent-card');
    expect(card).toHaveAttribute('data-compact', 'true');
    const row = screen.getByTestId('subagent-row');
    expect(row).toBeDisabled();
    expect(row).not.toHaveAttribute('aria-expanded');
    expect(row).not.toHaveAttribute('aria-controls');
    await user.click(row);
    expect(screen.queryByTestId('subagent-steps')).toBeNull();
    expect(router.calls).toHaveLength(0);
  });

  it('does not fetch steps until expanded, then loads and renders the transcript', async () => {
    const user = userEvent.setup();
    const gate = deferred<Response>();
    router.get(SUBAGENT_PATH, () => gate.promise);
    renderWithProviders(
      <SubagentCard item={subagentItem({ id: 's5', callId: 'call_77' })} conversationId="conv_1" />,
    );

    // Lazy: no request before the user expands the card.
    expect(router.calls).toHaveLength(0);
    const toggle = screen.getByTestId('subagent-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls');
    expect(screen.queryByTestId('subagent-steps')).toBeNull();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = screen.getByTestId('subagent-steps');
    expect(toggle.getAttribute('aria-controls')).toBe(panel.id);
    expect(await screen.findByRole('status', { name: 'Loading sub-agent steps' })).toBeInTheDocument();
    expect(router.calls).toHaveLength(1);
    const call = router.calls[0];
    expect(call?.method).toBe('GET');
    expect(call?.pathname).toBe(SUBAGENT_PATH);

    gate.resolve(
      jsonResponse([
        wireEvent({
          type: 'tool_action',
          action: 'command',
          tool_use_id: 'call_step',
          text: 'echo hi',
          message_id: 'm1',
        }),
        wireEvent({
          type: 'tool_result',
          action: 'command_completed',
          tool_use_id: 'call_step',
          visualization: { type: 'command', command: 'echo hi', output: 'hi' },
          message_id: 'm1',
        }),
        wireEvent({ type: 'assistant', text: 'Step finished', message_id: 'm1' }),
      ]),
    );

    const transcript = await screen.findByTestId('subagent-transcript');
    expect(within(transcript).getByTestId('tool-row')).toBeInTheDocument();
    expect(transcript).toHaveTextContent('echo hi');
    expect(within(transcript).getByTestId('message-agent')).toHaveTextContent('Step finished');
  });

  it('keeps the transcript cached when collapsing and expanding again', async () => {
    const user = userEvent.setup();
    router.get(SUBAGENT_PATH, () =>
      jsonResponse([wireEvent({ type: 'assistant', text: 'Cached step', message_id: 'm1' })]),
    );
    renderWithProviders(
      <SubagentCard item={subagentItem({ id: 's6', callId: 'call_77' })} conversationId="conv_1" />,
    );
    const toggle = screen.getByTestId('subagent-toggle');
    await user.click(toggle);
    await screen.findByTestId('subagent-transcript');
    expect(router.calls).toHaveLength(1);

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('subagent-steps')).toBeNull();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('subagent-transcript')).toHaveTextContent('Cached step');
    expect(router.calls).toHaveLength(1);
  });

  it('shows the handled 404 message without a Retry button', async () => {
    const user = userEvent.setup();
    router.get(SUBAGENT_PATH, () => errorResponse(404, 'Subagent transcript not found'));
    renderWithProviders(
      <SubagentCard item={subagentItem({ id: 's7', callId: 'call_77' })} conversationId="conv_1" />,
    );
    await user.click(screen.getByTestId('subagent-toggle'));
    const alert = await screen.findByTestId('subagent-error');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toHaveTextContent('Could not load steps');
    expect(alert).toHaveTextContent('Subagent transcript not found');
    expect(alert).toHaveTextContent('Only shared history runs keep sub-agent transcripts');
    expect(within(alert).queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(router.calls).toHaveLength(1);
  });

  it('shows a Retry button for non-404 errors and refetches successfully', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    router.get(SUBAGENT_PATH, () => {
      attempts += 1;
      if (attempts === 1) return errorResponse(400, 'Malformed request');
      return jsonResponse([wireEvent({ type: 'assistant', text: 'Recovered step', message_id: 'm1' })]);
    });
    renderWithProviders(
      <SubagentCard item={subagentItem({ id: 's8', callId: 'call_77' })} conversationId="conv_1" />,
    );
    await user.click(screen.getByTestId('subagent-toggle'));
    const alert = await screen.findByTestId('subagent-error');
    expect(alert).toHaveTextContent('Malformed request');
    const retry = within(alert).getByRole('button', { name: 'Retry' });
    await user.click(retry);
    const transcript = await screen.findByTestId('subagent-transcript');
    expect(transcript).toHaveTextContent('Recovered step');
    expect(router.calls).toHaveLength(2);
  });

  it('shows an empty-transcript notice when the endpoint returns no events', async () => {
    const user = userEvent.setup();
    router.get(SUBAGENT_PATH, () => jsonResponse([]));
    renderWithProviders(
      <SubagentCard item={subagentItem({ id: 's9', callId: 'call_77' })} conversationId="conv_1" />,
    );
    await user.click(screen.getByTestId('subagent-toggle'));
    expect(await screen.findByText('No steps recorded for this sub-agent.')).toBeInTheDocument();
    expect(screen.queryByTestId('subagent-transcript')).toBeNull();
  });

  it('explains that steps are unavailable without a conversation id', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SubagentCard item={subagentItem({ id: 's10', callId: 'call_77' })} conversationId="" />);
    await user.click(screen.getByTestId('subagent-toggle'));
    expect(screen.getByTestId('subagent-steps')).toHaveTextContent(
      'Steps are unavailable without a conversation id.',
    );
    await waitFor(() => {
      expect(router.calls).toHaveLength(0);
    });
  });
});
