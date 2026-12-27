import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setThemePreference } from '../../app/theme';
import { deferred, errorResponse, FetchRouter, jsonResponse } from '../../test/fetch';
import { conversation, runState } from '../../test/factories';
import { renderWithRouter } from '../../test/render';
import { useRunStore } from '../run/runStore';
import { Sidebar } from './Sidebar';

let router: FetchRouter;

beforeEach(() => {
  localStorage.clear();
  useRunStore.getState().resetAll();
  setThemePreference('system');
  router = new FetchRouter().install();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

type SidebarProps = ComponentProps<typeof Sidebar>;

function renderSidebar(overrides: Partial<SidebarProps> = {}, route = '/') {
  const props: SidebarProps = {
    activeConversationId: null,
    open: false,
    onClose: vi.fn(),
    onNavigate: vi.fn(),
    ...overrides,
  };
  return { props, ...renderWithRouter(<Sidebar {...props} />, { route }) };
}

describe('Sidebar', () => {
  it('lists conversations from the API with titles, ids and a count', async () => {
    router.get('/api/conversations', () =>
      jsonResponse([
        conversation('c1', 'Dog robot'),
        conversation('c2', ''),
        conversation('c3', 'BOM audit'),
      ]),
    );
    renderSidebar();
    const c1 = await screen.findByTestId('conversation-c1');
    expect(c1).toHaveTextContent('Dog robot');
    expect(c1).toHaveTextContent('c1');
    expect(c1).toHaveAttribute('href', '/tasks/c1');
    expect(screen.getByTestId('conversation-c2')).toHaveTextContent('Untitled task');
    expect(screen.getByTestId('conversation-c3')).toHaveTextContent('BOM audit');
    expect(screen.getByText('3 shown')).toBeInTheDocument();
    expect(screen.queryByTestId('conversation-c1')).not.toHaveAttribute('aria-current');
  });

  it('marks the active conversation link with aria-current', async () => {
    router.get('/api/conversations', () =>
      jsonResponse([conversation('c1', 'Dog robot'), conversation('c2', 'BOM audit')]),
    );
    renderSidebar({ activeConversationId: 'c2' }, '/tasks/c2');
    const c2 = await screen.findByTestId('conversation-c2');
    expect(c2).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('conversation-c1')).not.toHaveAttribute('aria-current');
  });

  it('shows a loading skeleton while conversations load', async () => {
    const gate = deferred<Response>();
    router.get('/api/conversations', () => gate.promise);
    renderSidebar();
    const skeleton = screen.getByTestId('sidebar-skeleton');
    expect(skeleton).toHaveAttribute('role', 'status');
    expect(skeleton).toHaveAccessibleName('Loading tasks');
    gate.resolve(jsonResponse([conversation('c1', 'Loaded task')]));
    expect(await screen.findByText('Loaded task')).toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-skeleton')).toBeNull();
  });

  it('shows the empty state when there are no conversations', async () => {
    router.get('/api/conversations', () => jsonResponse([]));
    renderSidebar();
    expect(await screen.findByTestId('sidebar-empty')).toHaveTextContent('No tasks yet');
    expect(screen.getByText('Start a new task to see it listed here.')).toBeInTheDocument();
  });

  it('filters conversations by title or id and clears the search', async () => {
    const user = userEvent.setup();
    router.get('/api/conversations', () =>
      jsonResponse([conversation('c1', 'Dog robot'), conversation('c2', 'BOM audit'), conversation('c3', 'Warranty')]),
    );
    renderSidebar();
    await screen.findByTestId('conversation-c1');
    const search = screen.getByTestId('sidebar-search');
    await user.type(search, 'robot');
    expect(screen.getByTestId('conversation-c1')).toBeInTheDocument();
    expect(screen.queryByTestId('conversation-c2')).toBeNull();
    expect(screen.getByText('1 shown')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'c3');
    expect(screen.getByTestId('conversation-c3')).toBeInTheDocument();
    expect(screen.queryByTestId('conversation-c1')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(search).toHaveValue('');
    expect(screen.getByTestId('conversation-c1')).toBeInTheDocument();
    expect(screen.getByText('3 shown')).toBeInTheDocument();
  });

  it('shows a no-match empty state and resets the search from there', async () => {
    const user = userEvent.setup();
    router.get('/api/conversations', () => jsonResponse([conversation('c1', 'Dog robot')]));
    renderSidebar();
    await screen.findByTestId('conversation-c1');
    await user.type(screen.getByTestId('sidebar-search'), 'nothing matches this');
    const empty = screen.getByTestId('sidebar-empty');
    expect(empty).toHaveTextContent('No tasks match your search');
    await user.click(within(empty).getByRole('button', { name: 'Clear search' }));
    expect(screen.getByTestId('conversation-c1')).toBeInTheDocument();
  });

  it('shows an error alert and reloads on Retry', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    router.get('/api/conversations', () => {
      attempts += 1;
      if (attempts === 1) return errorResponse(404, 'Sidebar down');
      return jsonResponse([conversation('c1', 'Recovered task')]);
    });
    renderSidebar();
    const alert = await screen.findByTestId('sidebar-error');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toHaveTextContent('Could not load tasks');
    expect(alert).toHaveTextContent('Sidebar down');
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Recovered task')).toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-error')).toBeNull();
    expect(attempts).toBe(2);
  });

  it('moves focus between conversation links with arrow keys, Home and End', async () => {
    router.get('/api/conversations', () =>
      jsonResponse([conversation('c1', 'One'), conversation('c2', 'Two'), conversation('c3', 'Three')]),
    );
    renderSidebar();
    const nav = await screen.findByTestId('conversation-list');
    const links = within(nav).getAllByRole('link');
    const [first, second, third] = links;
    if (!first || !second || !third) throw new Error('Expected three conversation links');

    first.focus();
    fireEvent.keyDown(nav, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    fireEvent.keyDown(nav, { key: 'ArrowDown' });
    expect(third).toHaveFocus();
    fireEvent.keyDown(nav, { key: 'ArrowDown' });
    expect(third).toHaveFocus();
    fireEvent.keyDown(nav, { key: 'ArrowUp' });
    expect(second).toHaveFocus();
    fireEvent.keyDown(nav, { key: 'ArrowUp' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(nav, { key: 'ArrowUp' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(nav, { key: 'End' });
    expect(third).toHaveFocus();
    fireEvent.keyDown(nav, { key: 'Home' });
    expect(first).toHaveFocus();
  });

  it('focuses the first conversation link on ArrowDown when nothing is focused', async () => {
    router.get('/api/conversations', () =>
      jsonResponse([conversation('c1', 'One'), conversation('c2', 'Two')]),
    );
    renderSidebar();
    const nav = await screen.findByTestId('conversation-list');
    const links = within(nav).getAllByRole('link');
    const first = links[0];
    if (!first) throw new Error('Expected a conversation link');
    expect(document.activeElement).not.toBe(first);
    fireEvent.keyDown(nav, { key: 'ArrowDown' });
    expect(first).toHaveFocus();
  });

  it('renders navigation links, close button and theme toggle', async () => {
    const user = userEvent.setup();
    router.get('/api/conversations', () => jsonResponse([]));
    const { props } = renderSidebar({ open: true });
    expect(screen.getByRole('link', { name: 'Energent home' })).toHaveAttribute('href', '/');
    const newTask = screen.getByTestId('new-task');
    expect(newTask).toHaveAttribute('href', '/');
    expect(newTask).toHaveTextContent('New task');
    await user.click(newTask);
    expect(props.onNavigate).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Close sidebar' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('theme-toggle')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar')).toHaveClass('translate-x-0');
  });

  it('marks a conversation as live in this tab while its active run is running', async () => {
    router.get('/api/conversations', () =>
      jsonResponse([conversation('c1', 'Running task'), conversation('c2', 'Idle task')]),
    );
    useRunStore.setState({
      runs: { run_live: runState({ runId: 'run_live', conversationId: 'c1', status: 'running' }) },
      conversationRuns: { c1: ['run_live'] },
      activeByConversation: { c1: 'run_live' },
    });
    renderSidebar();
    const c1 = await screen.findByTestId('conversation-c1');
    expect(within(c1).getByText('live in this tab')).toBeInTheDocument();
    expect(within(screen.getByTestId('conversation-c2')).queryByText('live in this tab')).toBeNull();
  });

  it('does not mark a conversation as live once its run finished', async () => {
    router.get('/api/conversations', () => jsonResponse([conversation('c1', 'Done task')]));
    useRunStore.setState({
      runs: { run_done: runState({ runId: 'run_done', conversationId: 'c1', status: 'success' }) },
      conversationRuns: { c1: ['run_done'] },
      activeByConversation: { c1: 'run_done' },
    });
    renderSidebar();
    const c1 = await screen.findByTestId('conversation-c1');
    await waitFor(() => {
      expect(c1).toBeInTheDocument();
    });
    expect(within(c1).queryByText('live in this tab')).toBeNull();
  });
});
