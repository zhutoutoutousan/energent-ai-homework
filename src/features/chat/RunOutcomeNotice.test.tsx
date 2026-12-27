import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { runState } from '../../test/factories';
import { RunOutcomeNotice } from './RunOutcomeNotice';

describe('RunOutcomeNotice', () => {
  it('renders a failed run with error, code, duration and a working Retry button', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <RunOutcomeNotice
        run={runState({
          runId: 'task_1',
          status: 'failed',
          error: 'Upstream exploded',
          errorCode: 'stream_error',
          createdAt: 1000,
          updatedAt: 4500,
        })}
        onRetry={onRetry}
      />,
    );
    const notice = screen.getByTestId('run-outcome');
    expect(notice).toHaveAttribute('data-status', 'failed');
    expect(notice).toHaveAttribute('data-error-code', 'stream_error');
    expect(notice).toHaveAttribute('role', 'alert');
    expect(screen.getByText('Run failed')).toBeInTheDocument();
    expect(screen.getByText('Upstream exploded')).toBeInTheDocument();
    expect(screen.getByText('stream_error').tagName).toBe('CODE');
    expect(notice).toHaveTextContent('Ended after 3.5 s');
    await user.click(screen.getByTestId('retry-run'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows "Run interrupted" for task_lost errors', () => {
    render(
      <RunOutcomeNotice
        run={runState({
          runId: 'task_2',
          status: 'failed',
          error: 'This run was interrupted — the server no longer has it.',
          errorCode: 'task_lost',
        })}
        onRetry={() => undefined}
      />,
    );
    expect(screen.getByText('Run interrupted')).toBeInTheDocument();
    expect(screen.queryByText('Run failed')).toBeNull();
    expect(screen.getByTestId('run-outcome')).toHaveAttribute('data-error-code', 'task_lost');
  });

  it('uses a fallback message when a failed run has no error text', () => {
    render(<RunOutcomeNotice run={runState({ runId: 'task_3', status: 'failed' })} onRetry={() => undefined} />);
    expect(screen.getByText('The agent stopped before finishing.')).toBeInTheDocument();
    expect(screen.getByTestId('run-outcome')).toHaveAttribute('data-error-code', '');
    expect(screen.getByTestId('run-outcome').querySelector('code')).toBeNull();
  });

  it('renders a cancelled run with "Run stopped" and a Run again button', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <RunOutcomeNotice
        run={runState({ runId: 'task_4', status: 'cancelled', createdAt: 2000, updatedAt: 3400 })}
        onRetry={onRetry}
      />,
    );
    const notice = screen.getByTestId('run-outcome');
    expect(notice).toHaveAttribute('data-status', 'cancelled');
    expect(screen.getByText('Run stopped')).toBeInTheDocument();
    expect(screen.getByText(/You stopped this run before it finished/)).toBeInTheDocument();
    expect(notice).toHaveTextContent('Stopped after 1.4 s');
    const button = screen.getByRole('button', { name: /Run again/ });
    expect(button).toHaveAttribute('data-testid', 'retry-run');
    await user.click(button);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders nothing for a successful or still-running run', () => {
    const { container, rerender } = render(
      <RunOutcomeNotice run={runState({ runId: 'task_5', status: 'success' })} onRetry={() => undefined} />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<RunOutcomeNotice run={runState({ runId: 'task_5', status: 'running' })} onRetry={() => undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
