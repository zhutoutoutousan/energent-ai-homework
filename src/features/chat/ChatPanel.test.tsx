import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deferred,
  errorResponse,
  FetchRouter,
  headerValue,
  jsonResponse,
  sseFrame,
  sseResponse,
} from '../../test/fetch';
import { messagesPage, wireEvent } from '../../test/factories';
import { installLayoutMetrics } from '../../test/layout';
import { renderWithProviders } from '../../test/render';
import { useRunStore } from '../run/runStore';
import { ChatPanel } from './ChatPanel';

let router: FetchRouter;
let restoreLayout: () => void;

function historyPath(conversationId: string): string {
  return `/api/v1/shared/${conversationId}/messages`;
}

function eventsPath(taskId: string): string {
  return `/api/tasks/${taskId}/events`;
}

function stopPath(taskId: string): string {
  return `/api/tasks/${taskId}/stop`;
}

beforeEach(() => {
  restoreLayout = installLayoutMetrics();
  localStorage.clear();
  useRunStore.getState().resetAll();
  router = new FetchRouter().install();
});

afterEach(() => {
  restoreLayout();
  vi.unstubAllGlobals();
});

function postTaskCalls() {
  return router.calls.filter((call) => call.method === 'POST' && call.pathname === '/api/tasks');
}

async function submitPrompt(user: ReturnType<typeof userEvent.setup>, text: string): Promise<void> {
  const input = screen.getByTestId('composer-input');
  await user.type(input, text);
  await user.click(screen.getByTestId('composer-send'));
}

describe('ChatPanel', () => {
  it('skips history for draft ids, paints the optimistic echo, and submits the draft conversation id', async () => {
    const user = userEvent.setup();
    const gate = deferred<Response>();
    router.post('/api/tasks', () => gate.promise);
    router.get(eventsPath('task_draft_1'), () =>
      sseResponse([sseFrame(1, { type: 'task_ended' })]),
    );
    const onSubmitted = vi.fn<(id: string) => void>();

    renderWithProviders(<ChatPanel conversationId="draft_abc" onSubmitted={onSubmitted} />);
    // Give resume/history effects a chance to run; neither should hit the network.
    await waitFor(() => {
      expect(screen.getByTestId('composer-input')).toBeInTheDocument();
    });
    expect(router.calls.filter((call) => call.method === 'GET')).toHaveLength(0);
    expect(screen.getByTestId('suggestions')).toBeInTheDocument();

    await submitPrompt(user, 'Design a gripper');

    const bubble = await screen.findByTestId('message-user');
    expect(bubble).toHaveAttribute('data-pending', 'true');
    expect(bubble).toHaveTextContent('Design a gripper');
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    expect(screen.getByTestId('run-progress')).toBeInTheDocument();
    expect(screen.getByTestId('live-announcer')).toHaveTextContent('Agent progress: Starting the agent…');
    expect(onSubmitted).toHaveBeenCalledTimes(1);
    const submittedId = onSubmitted.mock.calls[0]?.[0];
    expect(typeof submittedId).toBe('string');
    expect(String(submittedId).startsWith('sub_')).toBe(true);

    expect(screen.queryByTestId('composer-send')).toBeNull();
    expect(screen.getByTestId('composer-stop')).toBeInTheDocument();

    const calls = postTaskCalls();
    expect(calls).toHaveLength(1);
    expect(router.parseBody({ url: calls[0]?.url ?? '', method: 'POST', body: calls[0]?.body })).toEqual({
      conversation_id: 'draft_abc',
      scenario: 'happy',
    });
    // Still no history fetch for a draft conversation after submit.
    expect(
      router.calls.filter((call) => call.method === 'GET' && call.pathname.includes('/messages')),
    ).toHaveLength(0);

    gate.resolve(jsonResponse({ task_id: 'task_draft_1' }));
    await waitFor(() => {
      expect(screen.getByTestId('live-announcer')).toHaveTextContent('Run completed.');
    });
    expect(screen.getByTestId('message-user')).toHaveTextContent('Design a gripper');
    expect(screen.queryByTestId('run-progress')).toBeNull();
    expect(screen.getByTestId('composer-send')).toBeDisabled();
    expect(
      router.calls.filter((call) => call.method === 'GET' && call.pathname.includes('/messages')),
    ).toHaveLength(0);
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });

  it('loads history, streams SSE deltas into an assistant bubble and announces completion', async () => {
    const user = userEvent.setup();
    router.get(historyPath('conv_1'), () =>
      jsonResponse(
        messagesPage([
          wireEvent({ type: 'user', text: 'Old question', message_id: 'm1' }),
          wireEvent({ type: 'assistant', text: 'Old answer', message_id: 'm2' }),
        ]),
      ),
    );
    router.post('/api/tasks', () => jsonResponse({ task_id: 'task_happy' }));
    router.get(eventsPath('task_happy'), () =>
      sseResponse([
        sseFrame(1, { type: 'text_delta', message_id: 'task_msg', delta: 'Hello ' }),
        sseFrame(2, { type: 'text_delta', message_id: 'task_msg', delta: 'world' }),
        sseFrame(3, { type: 'task_ended' }),
      ]),
    );
    const onSubmitted = vi.fn();

    renderWithProviders(<ChatPanel conversationId="conv_1" onSubmitted={onSubmitted} />);
    expect(await screen.findByText('Old question')).toBeInTheDocument();
    expect(screen.getByText('Old answer')).toBeInTheDocument();
    expect(router.calls.filter((call) => call.method === 'GET' && call.pathname === historyPath('conv_1'))).toHaveLength(1);

    await submitPrompt(user, 'Write a poem');
    expect(await screen.findByText('Hello world')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('live-announcer')).toHaveTextContent('Run completed.');
    });
    expect(screen.queryByTestId('run-progress')).toBeNull();
    const userBubbles = screen.getAllByTestId('message-user');
    expect(userBubbles).toHaveLength(2);
    expect(userBubbles[1]).toHaveTextContent('Write a poem');
    expect(screen.getByText('Old question')).toBeInTheDocument();
    expect(onSubmitted).toHaveBeenCalledTimes(1);

    const calls = postTaskCalls();
    expect(calls).toHaveLength(1);
    const body: unknown = JSON.parse(calls[0]?.body ?? 'null');
    expect(body).toEqual({ conversation_id: 'conv_1', scenario: 'happy' });

    const streamCall = router.calls.find(
      (call) => call.method === 'GET' && call.pathname === eventsPath('task_happy'),
    );
    if (!streamCall) throw new Error('Expected an event stream request');
    expect(streamCall.search).toBe('?last_event_id=0');
    expect(headerValue(streamCall, 'Last-Event-ID')).toBe('0');
  });

  it('sends the selected mock scenario on POST api/tasks', async () => {
    const user = userEvent.setup();
    router.get(historyPath('conv_1'), () => jsonResponse(messagesPage([])));
    router.post('/api/tasks', () => jsonResponse({ task_id: 'task_slow' }));
    router.get(eventsPath('task_slow'), () => sseResponse([sseFrame(1, { type: 'task_ended' })]));

    renderWithProviders(<ChatPanel conversationId="conv_1" onSubmitted={vi.fn()} />);
    await waitFor(() => {
      expect(router.calls.some((call) => call.pathname === historyPath('conv_1'))).toBe(true);
    });
    await screen.findByTestId('suggestions');
    await user.selectOptions(screen.getByTestId('scenario-select'), 'slow_start');
    await submitPrompt(user, 'Slow task');
    await waitFor(() => {
      expect(screen.getByTestId('live-announcer')).toHaveTextContent('Run completed.');
    });
    const calls = postTaskCalls();
    expect(calls).toHaveLength(1);
    const body: unknown = JSON.parse(calls[0]?.body ?? 'null');
    expect(body).toEqual({ conversation_id: 'conv_1', scenario: 'slow_start' });
  });

  it('stops a hanging run via POST stop and shows the cancelled notice', async () => {
    const user = userEvent.setup();
    router.get(historyPath('conv_1'), () => jsonResponse(messagesPage([])));
    router.post('/api/tasks', () => jsonResponse({ task_id: 'task_stop' }));
    router.get(eventsPath('task_stop'), (request) =>
      sseResponse(
        [sseFrame(1, { type: 'text_delta', message_id: 'm_stop', delta: 'Partial output' })],
        { hang: true, signal: request.signal },
      ),
    );
    router.post(stopPath('task_stop'), () => new Response(null, { status: 204 }));

    renderWithProviders(<ChatPanel conversationId="conv_1" onSubmitted={vi.fn()} />);
    await screen.findByTestId('suggestions');
    await submitPrompt(user, 'Long running');

    expect(await screen.findByText('Partial output')).toBeInTheDocument();
    expect(screen.getByTestId('run-progress')).toBeInTheDocument();

    await user.click(screen.getByTestId('composer-stop'));

    const outcome = await screen.findByTestId('run-outcome');
    expect(outcome).toHaveAttribute('data-status', 'cancelled');
    expect(outcome).toHaveTextContent('Run stopped');
    expect(within(outcome).getByTestId('retry-run')).toHaveTextContent('Run again');
    expect(screen.getByTestId('live-announcer')).toHaveTextContent('Run stopped.');
    expect(screen.getByText('Partial output')).toBeInTheDocument();
    expect(screen.getByTestId('composer-send')).toBeInTheDocument();
    expect(screen.queryByTestId('run-progress')).toBeNull();

    const stopCalls = router.calls.filter(
      (call) => call.method === 'POST' && call.pathname === stopPath('task_stop'),
    );
    expect(stopCalls).toHaveLength(1);
  });

  it('shows a failed outcome notice on stream error and retries the prompt', async () => {
    const user = userEvent.setup();
    let taskCounter = 0;
    router.get(historyPath('conv_1'), () => jsonResponse(messagesPage([])));
    router.post('/api/tasks', () => {
      taskCounter += 1;
      return jsonResponse({ task_id: `task_fail_${String(taskCounter)}` });
    });
    router.get(eventsPath('task_fail_1'), () =>
      sseResponse([
        sseFrame(1, { type: 'text_delta', message_id: 'm_fail', delta: 'Half way' }),
        sseFrame(2, { type: 'error', code: 'MODEL_ERROR', message: 'Agent hit an error', retryable: true }),
      ]),
    );
    router.get(eventsPath('task_fail_2'), () =>
      sseResponse([
        sseFrame(1, { type: 'text_delta', message_id: 'm_ok', delta: 'Recovered answer' }),
        sseFrame(2, { type: 'task_ended' }),
      ]),
    );

    renderWithProviders(<ChatPanel conversationId="conv_1" onSubmitted={vi.fn()} />);
    await screen.findByTestId('suggestions');
    await submitPrompt(user, 'Do a risky thing');

    const outcome = await screen.findByTestId('run-outcome');
    expect(outcome).toHaveAttribute('data-status', 'failed');
    expect(outcome).toHaveAttribute('data-error-code', 'MODEL_ERROR');
    expect(outcome).toHaveTextContent('Run failed');
    expect(outcome).toHaveTextContent('Agent hit an error');
    expect(outcome).toHaveTextContent('MODEL_ERROR');
    expect(screen.getByTestId('live-announcer')).toHaveTextContent('Run failed. Agent hit an error');
    expect(screen.getByTestId('error-card')).toHaveTextContent('Agent hit an error');
    expect(screen.getByText('Half way')).toBeInTheDocument();

    await user.click(within(outcome).getByTestId('retry-run'));
    expect(await screen.findByText('Recovered answer')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('live-announcer')).toHaveTextContent('Run completed.');
    });
    expect(screen.queryByTestId('run-outcome')).toBeNull();
    expect(postTaskCalls()).toHaveLength(2);
    const retryBody: unknown = JSON.parse(postTaskCalls()[1]?.body ?? 'null');
    expect(retryBody).toEqual({ conversation_id: 'conv_1', scenario: 'happy' });
  });

  it('surfaces an error message when task creation fails', async () => {
    const user = userEvent.setup();
    router.get(historyPath('conv_1'), () => jsonResponse(messagesPage([])));
    router.post('/api/tasks', () => errorResponse(500, 'Backend exploded'));

    renderWithProviders(<ChatPanel conversationId="conv_1" onSubmitted={vi.fn()} />);
    await screen.findByTestId('suggestions');
    await submitPrompt(user, 'Will fail to start');

    const outcome = await screen.findByTestId('run-outcome');
    expect(outcome).toHaveAttribute('data-status', 'failed');
    expect(outcome).toHaveAttribute('data-error-code', 'submit_failed');
    expect(outcome).toHaveTextContent('Backend exploded');
    expect(screen.getByTestId('live-announcer')).toHaveTextContent('Run failed. Backend exploded');
    const errorCard = screen.getByTestId('error-card');
    expect(errorCard).toHaveTextContent('Could not start the run');
    expect(errorCard).toHaveTextContent('Backend exploded');
    expect(postTaskCalls()).toHaveLength(1);
    expect(router.calls.filter((call) => call.pathname.includes('/events'))).toHaveLength(0);
    expect(screen.getByTestId('composer-send')).toBeInTheDocument();
  });

  it('shows the history error card and recovers when Retry is clicked', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    router.get(historyPath('conv_1'), () => {
      attempts += 1;
      if (attempts === 1) return errorResponse(404, 'Conversation missing');
      return jsonResponse(
        messagesPage([wireEvent({ type: 'user', text: 'Found after retry', message_id: 'm1' })]),
      );
    });

    renderWithProviders(<ChatPanel conversationId="conv_1" onSubmitted={vi.fn()} />);
    const alert = await screen.findByTestId('history-error');
    expect(alert).toHaveTextContent('Conversation missing');
    await user.click(screen.getByTestId('history-retry'));
    expect(await screen.findByText('Found after retry')).toBeInTheDocument();
    expect(screen.queryByTestId('history-error')).toBeNull();
    expect(
      router.calls.filter((call) => call.method === 'GET' && call.pathname === historyPath('conv_1')),
    ).toHaveLength(2);
  });

  it('prefills the composer with a suggestion prompt and submits it', async () => {
    const user = userEvent.setup();
    router.post('/api/tasks', () => jsonResponse({ task_id: 'task_prefill' }));
    router.get(eventsPath('task_prefill'), () => sseResponse([sseFrame(1, { type: 'task_ended' })]));
    const onSubmitted = vi.fn();

    renderWithProviders(<ChatPanel conversationId="draft_prefill" onSubmitted={onSubmitted} />);
    const suggestions = screen.getByTestId('suggestions');
    const first = within(suggestions).getAllByRole('button')[0];
    if (!first) throw new Error('Expected a suggestion button');
    await user.click(first);
    const input = screen.getByTestId('composer-input');
    expect(input).toHaveValue(
      'Design a robotic dog that can climb stairs. Propose the leg mechanism and a build plan.',
    );
    await user.click(screen.getByTestId('composer-send'));
    await waitFor(() => {
      expect(screen.getByTestId('live-announcer')).toHaveTextContent('Run completed.');
    });
    expect(onSubmitted).toHaveBeenCalledTimes(1);
    expect(postTaskCalls()).toHaveLength(1);
    const body: unknown = JSON.parse(postTaskCalls()[0]?.body ?? 'null');
    expect(body).toEqual({ conversation_id: 'draft_prefill', scenario: 'happy' });
  });

  it('announces progress while streaming partial assistant text', async () => {
    const user = userEvent.setup();
    router.get(historyPath('conv_1'), () => jsonResponse(messagesPage([])));
    router.post('/api/tasks', () => jsonResponse({ task_id: 'task_progress' }));
    router.get(eventsPath('task_progress'), (request) =>
      sseResponse(
        [sseFrame(1, { type: 'text_delta', message_id: 'm_prog', delta: 'Streaming' })],
        { hang: true, signal: request.signal },
      ),
    );
    router.post(stopPath('task_progress'), () => new Response(null, { status: 204 }));

    renderWithProviders(<ChatPanel conversationId="conv_1" onSubmitted={vi.fn()} />);
    await screen.findByTestId('suggestions');
    await submitPrompt(user, 'Show progress');

    expect(await screen.findByText('Streaming')).toBeInTheDocument();
    const progress = await screen.findByTestId('run-progress');
    expect(progress).toHaveAttribute('role', 'status');
    expect(progress).toHaveTextContent('Writing the response…');
    expect(progress).toHaveTextContent('event #1');
    expect(screen.getByTestId('live-announcer')).toHaveTextContent('Agent progress: Writing the response…');

    // Clean up the hanging run so no timers or streams leak into other tests.
    await user.click(screen.getByTestId('composer-stop'));
    await screen.findByTestId('run-outcome');
  });
});
