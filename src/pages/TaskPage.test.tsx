import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setThemePreference } from '../app/theme';
import {
  deferred,
  errorResponse,
  FetchRouter,
  jsonResponse,
  sseFrame,
  sseResponse,
} from '../test/fetch';
import { conversation, messagesPage, wireEvent } from '../test/factories';
import { installLayoutMetrics } from '../test/layout';
import { createTestQueryClient } from '../test/render';
import { useRunStore } from '../features/run/runStore';
import { TaskPage } from './TaskPage';

let router: FetchRouter;
let restoreLayout: () => void;

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

function renderTaskPage(route: string) {
  const client = createTestQueryClient();
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/" element={<TaskPage />} />
          <Route path="/tasks/:conversationId" element={<TaskPage />} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...result, client };
}

function historyPath(conversationId: string): string {
  return `/api/v1/shared/${conversationId}/messages`;
}

beforeEach(() => {
  restoreLayout = installLayoutMetrics();
  localStorage.clear();
  useRunStore.getState().resetAll();
  setThemePreference('system');
  router = new FetchRouter().install();
  router.get('/api/conversations', () =>
    jsonResponse([conversation('conv_123', 'Dog robot'), conversation('conv_456', 'BOM audit')]),
  );
  router.get(historyPath('conv_123'), () =>
    jsonResponse(
      messagesPage([
        wireEvent({ type: 'user', text: 'First conversation question', message_id: 'm1' }),
        wireEvent({ type: 'assistant', text: 'First conversation answer', message_id: 'm2' }),
      ]),
    ),
  );
  router.get(historyPath('conv_456'), () =>
    jsonResponse(
      messagesPage([
        wireEvent({ type: 'user', text: 'Second conversation question', message_id: 'm1' }),
        wireEvent({ type: 'assistant', text: 'Second conversation answer', message_id: 'm2' }),
      ]),
    ),
  );
});

afterEach(() => {
  restoreLayout();
  vi.unstubAllGlobals();
});

describe('TaskPage', () => {
  it('mints a draft id on "/", skips history, submits with it and navigates to /tasks/<draft id>', async () => {
    const user = userEvent.setup();
    const gate = deferred<Response>();
    let postedConversationId: string | undefined;
    router.post('/api/tasks', (request) => {
      const body = JSON.parse(request.body ?? '{}') as { conversation_id?: string };
      postedConversationId = body.conversation_id;
      return gate.promise;
    });
    router.get('/api/tasks/task_page_1/events', () =>
      sseResponse([
        sseFrame(1, { type: 'text_delta', message_id: 'm_page', delta: 'Page answer' }),
        sseFrame(2, { type: 'task_ended' }),
      ]),
    );

    renderTaskPage('/');
    expect(screen.getByTestId('location')).toHaveTextContent('/');
    expect(await screen.findByTestId('suggestions')).toBeInTheDocument();
    await waitFor(() => {
      expect(router.calls.some((call) => call.pathname === '/api/conversations')).toBe(true);
    });
    expect(
      router.calls.filter((call) => call.method === 'GET' && call.pathname.includes('/messages')),
    ).toHaveLength(0);

    await user.type(screen.getByTestId('composer-input'), 'Build a stair climbing dog');
    await user.click(screen.getByTestId('composer-send'));

    const bubble = await screen.findByTestId('message-user');
    expect(bubble).toHaveAttribute('data-pending', 'true');
    expect(bubble).toHaveTextContent('Build a stair climbing dog');

    expect(postedConversationId).toBeDefined();
    expect(postedConversationId?.startsWith('draft_')).toBe(true);
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent(`/tasks/${postedConversationId ?? ''}`);
    });
    // Draft conversations never load server history, even after navigating to their route.
    expect(
      router.calls.filter((call) => call.method === 'GET' && call.pathname.includes('/messages')),
    ).toHaveLength(0);

    gate.resolve(jsonResponse({ task_id: 'task_page_1' }));
    expect(await screen.findByText('Page answer')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('live-announcer')).toHaveTextContent('Run completed.');
    });
    expect(screen.getByTestId('location')).toHaveTextContent(`/tasks/${postedConversationId ?? ''}`);
  });

  it('renders an existing conversation route with history, title and active sidebar entry', async () => {
    renderTaskPage('/tasks/conv_123');
    expect(await screen.findByText('First conversation question')).toBeInTheDocument();
    expect(screen.getByText('First conversation answer')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('topbar-title')).toHaveTextContent('Dog robot');
    });
    expect(screen.getByTestId('conversation-conv_123')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('location')).toHaveTextContent('/tasks/conv_123');

    const historyCalls = router.calls.filter(
      (call) => call.method === 'GET' && call.pathname === historyPath('conv_123'),
    );
    expect(historyCalls).toHaveLength(1);
    expect(historyCalls[0]?.search).toBe('?limit=100');
    // Details panel starts closed on narrow viewports (matchMedia stub returns false).
    expect(screen.queryByTestId('details-panel')).toBeNull();
    expect(screen.queryByTestId('suggestions')).toBeNull();
  });

  it('loads new history when navigating between conversations from the sidebar', async () => {
    const user = userEvent.setup();
    renderTaskPage('/tasks/conv_123');
    await screen.findByText('First conversation question');
    await user.click(screen.getByTestId('conversation-conv_456'));

    expect(await screen.findByText('Second conversation question')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/tasks/conv_456');
    await waitFor(() => {
      expect(screen.getByTestId('topbar-title')).toHaveTextContent('BOM audit');
    });
    expect(screen.getByTestId('conversation-conv_456')).toHaveAttribute('aria-current', 'page');
    expect(
      router.calls.filter((call) => call.method === 'GET' && call.pathname === historyPath('conv_456')),
    ).toHaveLength(1);
    expect(
      router.calls.filter((call) => call.method === 'GET' && call.pathname === historyPath('conv_123')),
    ).toHaveLength(1);
  });

  it('opens and closes the details panel from the top bar', async () => {
    const user = userEvent.setup();
    renderTaskPage('/tasks/conv_123');
    await screen.findByText('First conversation question');
    const toggle = screen.getByTestId('details-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const panel = await screen.findByTestId('details-panel');
    expect(within(panel).getByText('Run details')).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: 'Close details panel' }));
    expect(screen.queryByTestId('details-panel')).toBeNull();
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
  });

  it('opens the sidebar drawer from the top bar on narrow viewports', async () => {
    const user = userEvent.setup();
    const { container } = renderTaskPage('/');
    await screen.findByTestId('suggestions');
    const sidebar = screen.getByTestId('sidebar');
    expect(sidebar.className).toContain('-translate-x-full');
    await user.click(screen.getByTestId('open-sidebar'));
    expect(sidebar.className).toContain('translate-x-0');
    expect(container.querySelector('.fixed.inset-0.z-30')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Close sidebar' }));
    expect(sidebar.className).toContain('-translate-x-full');
  });

  it('shows the history error card on a conversation route and retries', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    router.get(historyPath('conv_broken'), () => {
      attempts += 1;
      if (attempts === 1) return errorResponse(404, 'History unavailable');
      return jsonResponse(
        messagesPage([wireEvent({ type: 'user', text: 'Recovered history', message_id: 'm1' })]),
      );
    });
    renderTaskPage('/tasks/conv_broken');
    const alert = await screen.findByTestId('history-error');
    expect(alert).toHaveTextContent('History unavailable');
    // Title falls back to "Task" for an unknown conversation id.
    expect(await screen.findByTestId('topbar-title')).toHaveTextContent('Task');
    await user.click(screen.getByTestId('history-retry'));
    expect(await screen.findByText('Recovered history')).toBeInTheDocument();
    expect(screen.queryByTestId('history-error')).toBeNull();
  });
});
