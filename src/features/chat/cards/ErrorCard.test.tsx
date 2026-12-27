import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { errorItem } from '../../../test/factories';
import { ErrorCard } from './ErrorCard';

describe('ErrorCard', () => {
  it('renders title, message and code chip as an alert', () => {
    render(
      <ErrorCard
        item={errorItem({
          id: 'err_1',
          title: 'Agent error',
          message: 'Tool crashed',
          code: 'tool_failed',
          retryable: false,
        })}
      />,
    );
    const card = screen.getByRole('alert');
    expect(card).toHaveAttribute('data-testid', 'error-card');
    expect(card).toHaveAttribute('data-error-code', 'tool_failed');
    expect(screen.getByText('Agent error')).toBeInTheDocument();
    expect(screen.getByText('Tool crashed')).toBeInTheDocument();
    expect(screen.getByText('tool_failed').tagName).toBe('CODE');
    expect(screen.queryByRole('button', { name: /Retry/ })).toBeNull();
  });

  it('shows Retry only when retryable and a handler is supplied, and calls it', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <ErrorCard item={errorItem({ id: 'err_2', message: 'Try again', retryable: true })} onRetry={onRetry} />,
    );
    const button = screen.getByRole('button', { name: /Retry/ });
    await user.click(button);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('hides Retry when retryable but no handler is supplied', () => {
    render(<ErrorCard item={errorItem({ id: 'err_3', message: 'Try again', retryable: true })} />);
    expect(screen.queryByRole('button', { name: /Retry/ })).toBeNull();
  });

  it('hides Retry when the error is not retryable even with a handler', () => {
    render(
      <ErrorCard item={errorItem({ id: 'err_4', message: 'Fatal', retryable: false })} onRetry={() => undefined} />,
    );
    expect(screen.queryByRole('button', { name: /Retry/ })).toBeNull();
  });

  it('omits the code chip and uses an empty data attribute when no code exists', () => {
    render(<ErrorCard item={errorItem({ id: 'err_5', message: 'Plain failure' })} />);
    const card = screen.getByTestId('error-card');
    expect(card).toHaveAttribute('data-error-code', '');
    expect(card.querySelector('code')).toBeNull();
  });
});
