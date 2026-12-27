import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setThemePreference } from '../../app/theme';
import { FetchRouter, jsonResponse } from '../../test/fetch';
import { assistantItem, conversation, runState, subagentItem, userItem } from '../../test/factories';
import { renderWithRouter } from '../../test/render';
import { useRunStore } from '../run/runStore';
import type { ConnectionState } from '../run/runStore';
import { TopBar } from './TopBar';

let router: FetchRouter;

function openConnection(overrides: Partial<ConnectionState> = {}): ConnectionState {
  return {
    status: 'open',
    attempt: 0,
    resynced: false,
    stalledSince: null,
    error: null,
    updatedAt: 1,
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  useRunStore.getState().resetAll();
  setThemePreference('system');
  router = new FetchRouter().install();
  router.get('/api/conversations', () => jsonResponse([]));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

type TopBarProps = ComponentProps<typeof TopBar>;

function renderTopBar(overrides: Partial<TopBarProps> = {}) {
  const props: TopBarProps = {
    conversationId: null,
    detailsOpen: false,
    onToggleDetails: vi.fn(),
    onOpenSidebar: vi.fn(),
    ...overrides,
  };
  return { props, ...renderWithRouter(<TopBar {...props} />) };
}

describe('TopBar', () => {
  it('shows the matching conversation title from the API', async () => {
    router.get('/api/conversations', () =>
      jsonResponse([conversation('conv_1', 'Dog robot'), conversation('conv_2', 'BOM audit')]),
    );
    renderTopBar({ conversationId: 'conv_1' });
    await waitFor(() => {
      expect(screen.getByTestId('topbar-title')).toHaveTextContent('Dog robot');
    });
    const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(breadcrumb).toHaveTextContent('Tasks');
    expect(screen.getByRole('link', { name: 'Tasks' })).toHaveAttribute('href', '/');
  });

  it('falls back to the first user message of the active run, sliced to 60 characters', async () => {
    const prompt = 'Build a six legged stair climbing robot with printable compliant legs and a battery tray';
    const expected = prompt.slice(0, 60);
    useRunStore.setState({
      runs: {
        run_1: runState({
          runId: 'run_1',
          conversationId: 'conv_x',
          prompt,
          status: 'running',
          items: [userItem({ id: 'msg_sub', text: prompt, pending: true })],
        }),
      },
      conversationRuns: { conv_x: ['run_1'] },
      activeByConversation: { conv_x: 'run_1' },
      connections: { run_1: openConnection() },
    });
    renderTopBar({ conversationId: 'conv_x' });
    await waitFor(() => {
      expect(screen.getByTestId('topbar-title')).toHaveTextContent(expected);
    });
    expect(screen.getByTestId('topbar-title').textContent).toBe(expected);
  });

  it('falls back to "Task" for an unknown id and "New task" without a conversation', async () => {
    const { unmount } = renderTopBar({ conversationId: 'conv_unknown' });
    await waitFor(() => {
      expect(screen.getByTestId('topbar-title')).toHaveTextContent('Task');
    });
    unmount();
    renderTopBar({ conversationId: null });
    expect(screen.getByTestId('topbar-title')).toHaveTextContent('New task');
  });

  it('shows a running status chip with the progress label', async () => {
    useRunStore.setState({
      runs: {
        run_run: runState({
          runId: 'run_run',
          conversationId: 'conv_x',
          status: 'running',
          items: [userItem({ id: 'msg_1', text: 'Hi' }), assistantItem({ id: 'msg:1:assistant', text: 'Writing' })],
        }),
      },
      conversationRuns: { conv_x: ['run_run'] },
      activeByConversation: { conv_x: 'run_run' },
      connections: { run_run: openConnection() },
    });
    renderTopBar({ conversationId: 'conv_x' });
    const chip = await screen.findByTestId('topbar-status');
    expect(chip).toHaveAttribute('data-status', 'running');
    expect(chip).toHaveTextContent('Writing the response…');
    expect(chip).toHaveAttribute('title', 'Writing the response…');
  });

  it('shows "Starting…" while the active run is still pending', async () => {
    useRunStore.setState({
      runs: {
        run_pending: runState({
          runId: 'run_pending',
          conversationId: 'conv_x',
          status: 'running',
          pending: true,
          items: [userItem({ id: 'msg_sub', text: 'Hi', pending: true })],
        }),
      },
      conversationRuns: { conv_x: ['run_pending'] },
      activeByConversation: { conv_x: 'run_pending' },
      connections: { run_pending: openConnection({ status: 'connecting' }) },
    });
    renderTopBar({ conversationId: 'conv_x' });
    const chip = await screen.findByTestId('topbar-status');
    expect(chip).toHaveAttribute('data-status', 'running');
    expect(chip).toHaveTextContent('Starting…');
  });

  it('shows a stalled status chip when the connection is stalled', async () => {
    useRunStore.setState({
      runs: {
        run_stall: runState({
          runId: 'run_stall',
          conversationId: 'conv_x',
          status: 'running',
          items: [userItem({ id: 'u', text: 'Hi' }), subagentItem({ id: 's', callId: 'call_s', name: 'Helper' })],
        }),
      },
      conversationRuns: { conv_x: ['run_stall'] },
      activeByConversation: { conv_x: 'run_stall' },
      connections: { run_stall: openConnection({ status: 'stalled' }) },
    });
    renderTopBar({ conversationId: 'conv_x' });
    const chip = await screen.findByTestId('topbar-status');
    expect(chip).toHaveAttribute('data-status', 'stalled');
    expect(chip).toHaveTextContent('Stalled');
  });

  it('shows a reconnecting status chip while reconnecting', async () => {
    useRunStore.setState({
      runs: {
        run_rec: runState({
          runId: 'run_rec',
          conversationId: 'conv_x',
          status: 'running',
          items: [userItem({ id: 'u', text: 'Hi' }), assistantItem({ id: 'a', text: 'Working' })],
        }),
      },
      conversationRuns: { conv_x: ['run_rec'] },
      activeByConversation: { conv_x: 'run_rec' },
      connections: { run_rec: openConnection({ status: 'reconnecting', attempt: 1 }) },
    });
    renderTopBar({ conversationId: 'conv_x' });
    const chip = await screen.findByTestId('topbar-status');
    expect(chip).toHaveAttribute('data-status', 'reconnecting');
    expect(chip).toHaveTextContent('Reconnecting…');
  });

  it('hides the status chip when the active run is not running', async () => {
    useRunStore.setState({
      runs: {
        run_done: runState({ runId: 'run_done', conversationId: 'conv_x', status: 'success' }),
      },
      conversationRuns: { conv_x: ['run_done'] },
      activeByConversation: { conv_x: 'run_done' },
      connections: { run_done: openConnection({ status: 'closed' }) },
    });
    renderTopBar({ conversationId: 'conv_x' });
    await waitFor(() => {
      expect(screen.getByTestId('topbar-title')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('topbar-status')).toBeNull();
  });

  it('reflects detailsOpen on the details toggle and toggles on click', async () => {
    const user = userEvent.setup();
    const { props, unmount } = renderTopBar({ detailsOpen: false });
    const toggle = screen.getByTestId('details-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(toggle).toHaveAccessibleName('Toggle details panel');
    await user.click(toggle);
    expect(props.onToggleDetails).toHaveBeenCalledTimes(1);
    unmount();

    renderTopBar({ detailsOpen: true });
    expect(screen.getByTestId('details-toggle')).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens the sidebar and exposes the theme cycle button', async () => {
    const user = userEvent.setup();
    const { props } = renderTopBar();
    await user.click(screen.getByTestId('open-sidebar'));
    expect(props.onOpenSidebar).toHaveBeenCalledTimes(1);
    const cycle = screen.getByTestId('theme-cycle');
    expect(cycle).toHaveAccessibleName('Theme: system. Switch theme');
  });
});
