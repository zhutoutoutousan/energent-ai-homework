import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { thinkingItem } from '../../../test/factories';
import { ReasoningBlock } from './ReasoningBlock';

describe('ReasoningBlock', () => {
  it('renders a collapsed details summary with title and char count', () => {
    render(<ReasoningBlock item={thinkingItem({ id: 't1', text: 'abcde' })} />);
    const details = screen.getByTestId('reasoning-block');
    expect(details.tagName).toBe('DETAILS');
    expect(details).not.toHaveAttribute('open');
    expect(screen.getByText('Thinking')).toBeInTheDocument();
    expect(screen.getByText('5 chars')).toBeInTheDocument();
    expect(screen.getByText('abcde')).toBeInTheDocument();
  });

  it('toggles open and closed when the summary is clicked', async () => {
    const user = userEvent.setup();
    render(<ReasoningBlock item={thinkingItem({ id: 't2', text: 'deep thought' })} />);
    const details = screen.getByTestId('reasoning-block');
    await user.click(screen.getByText('Thinking'));
    expect(details).toHaveAttribute('open');
    await user.click(screen.getByText('Thinking'));
    expect(details).not.toHaveAttribute('open');
  });

  it('counts unicode code units in the char count', () => {
    const text = 'a'.repeat(120);
    render(<ReasoningBlock item={thinkingItem({ id: 't3', text })} />);
    expect(screen.getByText('120 chars')).toBeInTheDocument();
  });
});
