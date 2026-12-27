import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { contextUsageItem } from '../../../test/factories';
import { ContextUsageRow } from './ContextUsageRow';

function barOf(): Element | null | undefined {
  return screen.getByTestId('context-usage').querySelector('[style]');
}

describe('ContextUsageRow', () => {
  it('formats token counts compactly and shows the accessible percent', () => {
    render(<ContextUsageRow item={contextUsageItem({ id: 'c1', totalTokens: 12345, maxTokens: 200000 })} />);
    const row = screen.getByTestId('context-usage');
    expect(row).toHaveTextContent('12.3K / 200K');
    expect(row).toHaveTextContent('6% of context used.');
  });

  it('uses the primary tone below 60%', () => {
    render(<ContextUsageRow item={contextUsageItem({ id: 'c2', totalTokens: 590, maxTokens: 1000 })} />);
    expect(barOf()?.className).toContain('bg-primary');
    expect(barOf()?.className ?? '').not.toContain('bg-warning');
    expect(barOf()?.className ?? '').not.toContain('bg-destructive');
    expect(screen.getByTestId('context-usage')).toHaveTextContent('59% of context used.');
  });

  it('uses the warning tone at exactly 60%', () => {
    render(<ContextUsageRow item={contextUsageItem({ id: 'c3', totalTokens: 600, maxTokens: 1000 })} />);
    expect(barOf()?.className).toContain('bg-warning');
    expect(screen.getByTestId('context-usage')).toHaveTextContent('60% of context used.');
  });

  it('uses the destructive tone at exactly 85% and above', () => {
    const { rerender } = render(
      <ContextUsageRow item={contextUsageItem({ id: 'c4', totalTokens: 850, maxTokens: 1000 })} />,
    );
    expect(barOf()?.className).toContain('bg-destructive');
    expect(screen.getByTestId('context-usage')).toHaveTextContent('85% of context used.');
    rerender(<ContextUsageRow item={contextUsageItem({ id: 'c5', totalTokens: 1000, maxTokens: 1000 })} />);
    expect(barOf()?.className).toContain('bg-destructive');
    expect(screen.getByTestId('context-usage')).toHaveTextContent('100% of context used.');
  });

  it('rounds the percentage and enforces a minimum visible bar width', () => {
    const { rerender } = render(
      <ContextUsageRow item={contextUsageItem({ id: 'c6', totalTokens: 2, maxTokens: 3 })} />,
    );
    expect(screen.getByTestId('context-usage')).toHaveTextContent('67% of context used.');
    rerender(<ContextUsageRow item={contextUsageItem({ id: 'c7', totalTokens: 0, maxTokens: 1000 })} />);
    expect(screen.getByTestId('context-usage')).toHaveTextContent('0% of context used.');
    expect((barOf() as HTMLElement | null)?.style.width).toBe('2%');
  });

  it('handles maxTokens of zero without dividing by zero', () => {
    render(<ContextUsageRow item={contextUsageItem({ id: 'c8', totalTokens: 500, maxTokens: 0 })} />);
    const row = screen.getByTestId('context-usage');
    expect(row).toHaveTextContent('0% of context used.');
    expect(barOf()?.className).toContain('bg-primary');
  });

  it('puts input/output/cache breakdown in the title attribute', () => {
    render(
      <ContextUsageRow
        item={contextUsageItem({
          id: 'c9',
          totalTokens: 9000,
          maxTokens: 100000,
          inputTokens: 1000,
          outputTokens: 500,
          cacheReadTokens: 2000,
        })}
      />,
    );
    expect(screen.getByTestId('context-usage')).toHaveAttribute(
      'title',
      'input 1K · output 500 · cache read 2K',
    );
  });

  it('omits missing breakdown parts from the title', () => {
    render(
      <ContextUsageRow
        item={contextUsageItem({ id: 'c10', totalTokens: 9000, maxTokens: 100000, inputTokens: 1500 })}
      />,
    );
    expect(screen.getByTestId('context-usage')).toHaveAttribute('title', 'input 1.5K');
  });
});
