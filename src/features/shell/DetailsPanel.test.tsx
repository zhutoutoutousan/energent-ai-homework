import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentVitals } from '../../metrics';
import { FetchRouter, jsonResponse } from '../../test/fetch';
import {
  assistantItem,
  deliverableFile,
  fileItem,
  messagesPage,
  runState,
  subagentItem,
  userItem,
} from '../../test/factories';
import { renderWithProviders } from '../../test/render';
import { useRunStore } from '../run/runStore';
import type { ConnectionState } from '../run/runStore';
import { DetailsPanel } from './DetailsPanel';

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
  router = new FetchRouter().install();
  router.get('/api/v1/shared/conv_1/messages', () => jsonResponse(messagesPage([])));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function desktopPanel(): HTMLElement {
  return screen.getByTestId('details-panel');
}

function metricValue(panel: HTMLElement, label: string): string {
  const dt = within(panel).getByText(label);
  const dd = dt.nextElementSibling;
  if (!dd) throw new Error(`Missing value element for ${label}`);
  return dd.textContent ?? '';
}

function streamValue(panel: HTMLElement): string {
  const dt = within(panel).getByText('Stream');
  const dd = dt.nextElementSibling;
  if (!dd) throw new Error('Missing Stream value');
  return dd.textContent ?? '';
}

describe('DetailsPanel', () => {
  it('renders nothing and does not fetch when closed', async () => {
    const { container } = renderWithProviders(
      <DetailsPanel conversationId="conv_1" open={false} onClose={vi.fn()} />,
    );
    await waitFor(() => {
      expect(container).toBeEmptyDOMElement();
    });
    expect(router.calls).toHaveLength(0);
    expect(screen.queryByTestId('details-panel')).toBeNull();
  });

  it('shows empty states, defaults and the close button when there is no conversation or run', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<DetailsPanel conversationId={null} open onClose={onClose} />);
    const panel = desktopPanel();
    expect(within(panel).getByText('Run details')).toBeInTheDocument();
    expect(within(panel).getByText('No run')).toBeInTheDocument();
    expect(within(panel).getByText(/No live run in this tab\./)).toBeInTheDocument();
    expect(within(panel).getByText('No output files in this conversation yet.')).toBeInTheDocument();
    expect(within(panel).getByText('No sub-agents in this conversation.')).toBeInTheDocument();
    expect(router.calls).toHaveLength(0);

    const telemetry = within(panel).getByTestId('details-telemetry');
    expect(metricValue(telemetry, 'First progress')).toBe('—');
    expect(metricValue(telemetry, 'Echo paint')).toBe('—');
    expect(metricValue(telemetry, 'INP (run window)')).toBe('—');
    expect(metricValue(telemetry, 'LCP')).toBe('—');
    expect(metricValue(telemetry, 'CLS')).toBe('—');

    await user.click(within(panel).getByRole('button', { name: 'Close details panel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows active run details, deliverables and sub-agents, and previews a deliverable', async () => {
    const user = userEvent.setup();
    const now = Date.now();
    useRunStore.setState({
      runs: {
        run_1: runState({
          runId: 'run_1',
          conversationId: 'conv_1',
          status: 'running',
          lastEventId: 7,
          createdAt: now,
          updatedAt: now,
          items: [
            fileItem({
              id: 'file:1',
              file: deliverableFile({
                id: 'd1',
                name: 'render.png',
                kind: 'png',
                url: 'https://cdn.example.test/render.png',
                description: 'Front view',
              }),
            }),
            subagentItem({ id: 'sa1', callId: 'call_a', name: 'CAD designer', role: 'CAD', status: 'done' }),
            subagentItem({ id: 'sa2', callId: 'call_b', name: 'Reviewer', status: 'failed' }),
            subagentItem({ id: 'sa3', callId: 'call_c', name: 'Helper', status: 'running' }),
          ],
        }),
      },
      conversationRuns: { conv_1: ['run_1'] },
      activeByConversation: { conv_1: 'run_1' },
      connections: { run_1: openConnection({ resynced: true }) },
    });
    renderWithProviders(<DetailsPanel conversationId="conv_1" open onClose={vi.fn()} />);
    const panel = desktopPanel();
    const runSection = within(panel).getByRole('region', { name: 'Run status' });
    expect(within(runSection).getByText('Running')).toBeInTheDocument();
    expect(within(runSection).getByTestId('details-run-label')).toHaveTextContent('Sub-agent: Helper');
    expect(within(runSection).getByTestId('details-last-seq')).toHaveTextContent('event #7');
    expect(within(runSection).getByTestId('details-item-count')).toHaveTextContent('4');
    expect(within(runSection).getByTitle('run_1')).toBeInTheDocument();
    expect(within(runSection).getByTestId('details-elapsed').textContent ?? '').not.toBe('');
    expect(streamValue(panel)).toBe('Streaming · resynced');

    const deliverables = within(panel).getByRole('region', { name: 'Deliverables' });
    expect(within(deliverables).getByText('render.png')).toBeInTheDocument();
    expect(within(deliverables).getByText('Image · Front view')).toBeInTheDocument();
    await user.click(within(deliverables).getByTitle('Open render.png'));
    const dialog = screen.getByTestId('file-preview-dialog');
    expect(dialog).toHaveAccessibleName('Preview render.png');
    expect(screen.getByTestId('preview-image')).toHaveAttribute('src', 'https://cdn.example.test/render.png');
    await user.click(screen.getByRole('button', { name: 'Close preview' }));
    expect(screen.queryByTestId('file-preview-dialog')).toBeNull();

    const subagents = within(panel).getByRole('region', { name: 'Sub-agents' });
    expect(within(subagents).getByText('CAD designer')).toBeInTheDocument();
    expect(within(subagents).getByText('CAD')).toBeInTheDocument();
    expect(within(subagents).getByText('Reviewer')).toBeInTheDocument();
    // Reviewer and Helper have no role, so both fall back to "Sub-agent".
    expect(within(subagents).getAllByText('Sub-agent')).toHaveLength(2);
    expect(within(subagents).getByText('Done')).toBeInTheDocument();
    expect(within(subagents).getByText('Failed')).toBeInTheDocument();
    expect(within(subagents).getByText('Running')).toBeInTheDocument();
  });

  it('shows the completed last run with a deterministic duration and closed stream', async () => {
    useRunStore.setState({
      runs: {
        run_done: runState({
          runId: 'run_done',
          conversationId: 'conv_1',
          status: 'success',
          lastEventId: 3,
          createdAt: 1_700_000_000_000,
          updatedAt: 1_700_000_001_500,
          items: [userItem({ id: 'u1', text: 'Hi' }), assistantItem({ id: 'a1', text: 'Done' })],
        }),
      },
      conversationRuns: { conv_1: ['run_done'] },
      activeByConversation: { conv_1: null },
    });
    renderWithProviders(<DetailsPanel conversationId="conv_1" open onClose={vi.fn()} />);
    const panel = desktopPanel();
    const runSection = within(panel).getByRole('region', { name: 'Run status' });
    expect(within(runSection).getByText('Completed')).toBeInTheDocument();
    expect(within(runSection).getByTestId('details-run-label')).toHaveTextContent('Run completed');
    expect(within(runSection).getByTestId('details-elapsed')).toHaveTextContent('1.5 s');
    expect(within(runSection).getByTestId('details-last-seq')).toHaveTextContent('event #3');
    expect(within(runSection).getByTestId('details-item-count')).toHaveTextContent('2');
    expect(streamValue(panel)).toBe('Closed');
  });

  it('shows failed and cancelled last runs with their labels', async () => {
    useRunStore.setState({
      runs: {
        run_fail: runState({
          runId: 'run_fail',
          conversationId: 'conv_1',
          status: 'failed',
          error: 'Agent exploded',
          errorCode: 'MODEL_ERROR',
          createdAt: 1_700_000_000_000,
          updatedAt: 1_700_000_003_500,
        }),
      },
      conversationRuns: { conv_1: ['run_fail'] },
      activeByConversation: { conv_1: null },
    });
    const { unmount } = renderWithProviders(<DetailsPanel conversationId="conv_1" open onClose={vi.fn()} />);
    const failedPanel = desktopPanel();
    expect(within(failedPanel).getByText('Failed')).toBeInTheDocument();
    expect(within(failedPanel).getByTestId('details-run-label')).toHaveTextContent('Agent exploded');
    expect(within(failedPanel).getByTestId('details-elapsed')).toHaveTextContent('3.5 s');
    unmount();

    useRunStore.setState({
      runs: {
        run_cancel: runState({
          runId: 'run_cancel',
          conversationId: 'conv_1',
          status: 'cancelled',
          createdAt: 1_700_000_000_000,
          updatedAt: 1_700_000_001_500,
        }),
      },
      conversationRuns: { conv_1: ['run_cancel'] },
      activeByConversation: { conv_1: null },
    });
    renderWithProviders(<DetailsPanel conversationId="conv_1" open onClose={vi.fn()} />);
    const cancelledPanel = desktopPanel();
    expect(within(cancelledPanel).getByText('Stopped')).toBeInTheDocument();
    expect(within(cancelledPanel).getByTestId('details-run-label')).toHaveTextContent('Run stopped by you');
  });

  it('shows a pending run as Starting', async () => {
    useRunStore.setState({
      runs: {
        run_pending: runState({
          runId: 'run_pending',
          conversationId: 'conv_1',
          status: 'running',
          pending: true,
          items: [userItem({ id: 'msg_sub', text: 'Hi', pending: true })],
        }),
      },
      conversationRuns: { conv_1: ['run_pending'] },
      activeByConversation: { conv_1: 'run_pending' },
      connections: { run_pending: openConnection({ status: 'connecting' }) },
    });
    renderWithProviders(<DetailsPanel conversationId="conv_1" open onClose={vi.fn()} />);
    const panel = desktopPanel();
    expect(within(panel).getByText('Starting')).toBeInTheDocument();
    expect(within(panel).getByTestId('details-run-label')).toHaveTextContent('Starting the agent…');
    expect(streamValue(panel)).toBe('Connecting');
  });

  it('prefers the active run over the last finished run', async () => {
    const now = Date.now();
    useRunStore.setState({
      runs: {
        run_done: runState({
          runId: 'run_done',
          conversationId: 'conv_1',
          status: 'success',
          items: [userItem({ id: 'u', text: 'Old' })],
        }),
        run_active: runState({
          runId: 'run_active',
          conversationId: 'conv_1',
          status: 'running',
          createdAt: now,
          updatedAt: now,
          items: [userItem({ id: 'u2', text: 'New' }), assistantItem({ id: 'a2', text: 'Working' })],
        }),
      },
      conversationRuns: { conv_1: ['run_done', 'run_active'] },
      activeByConversation: { conv_1: 'run_active' },
      connections: { run_active: openConnection() },
    });
    renderWithProviders(<DetailsPanel conversationId="conv_1" open onClose={vi.fn()} />);
    const panel = desktopPanel();
    expect(within(panel).getByText('Running')).toBeInTheDocument();
    expect(within(panel).getByTestId('details-run-label')).toHaveTextContent('Writing the response…');
    expect(within(panel).getByTitle('run_active')).toBeInTheDocument();
  });

  it('shows the last finished run when there is no active run', async () => {
    useRunStore.setState({
      runs: {
        run_done: runState({
          runId: 'run_done',
          conversationId: 'conv_1',
          status: 'success',
          items: [userItem({ id: 'u', text: 'Old' })],
        }),
      },
      conversationRuns: { conv_1: ['run_done'] },
      activeByConversation: { conv_1: null },
    });
    renderWithProviders(<DetailsPanel conversationId="conv_1" open onClose={vi.fn()} />);
    const panel = desktopPanel();
    expect(within(panel).getByText('Completed')).toBeInTheDocument();
    expect(within(panel).getByTestId('details-run-label')).toHaveTextContent('Run completed');
    expect(streamValue(panel)).toBe('Closed');
  });

  it('renders telemetry from the agentVitals summary', async () => {
    renderWithProviders(<DetailsPanel conversationId={null} open onClose={vi.fn()} />);
    const telemetry = within(desktopPanel()).getByTestId('details-telemetry');
    act(() => {
      agentVitals.runStarted({ submitId: 'sub_telemetry', runId: 'run_telemetry' });
      agentVitals.streamReconnect('run_telemetry', { attempt: 1 });
      agentVitals.runStalled('run_telemetry', { silenceMs: 100 });
      agentVitals.runResumeSynced('run_telemetry');
    });
    await waitFor(() => {
      expect(metricValue(telemetry, 'Runs started')).toBe('1');
    });
    expect(metricValue(telemetry, 'Reconnects')).toBe('1');
    expect(metricValue(telemetry, 'Resyncs / stalls')).toBe('1 / 1');
  });
});
