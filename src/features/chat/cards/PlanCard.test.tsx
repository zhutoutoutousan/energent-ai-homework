import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mustGet, planItem, planStep } from '../../../test/factories';
import { PlanCard } from './PlanCard';

describe('PlanCard', () => {
  it('renders a pending plan: badge, progressbar and step statuses', () => {
    render(
      <PlanCard
        item={planItem({
          id: 'p1',
          steps: [
            planStep({ id: 's1', title: 'Outline', status: 'pending' }),
            planStep({ id: 's2', title: 'Draft', status: 'pending' }),
          ],
          allCompleted: false,
        })}
      />,
    );
    const card = screen.getByTestId('plan-card');
    expect(card).toHaveAttribute('data-status', 'pending');
    expect(card).toHaveAccessibleName('Plan: Task list');
    expect(screen.getByText('Queued')).toBeInTheDocument();
    expect(screen.getByText('0 of 2 steps')).toBeInTheDocument();
    const bar = screen.getByRole('progressbar', { name: 'Plan progress' });
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '2');
    expect(bar).toHaveAttribute('aria-valuenow', '0');
    expect(card.querySelectorAll('li[data-step-status="pending"]')).toHaveLength(2);
    expect(card).toHaveTextContent('(pending)');
  });

  it('renders an active plan when some steps are active or done', () => {
    render(
      <PlanCard
        item={planItem({
          id: 'p2',
          steps: [
            planStep({ id: 's1', title: 'Outline', status: 'done' }),
            planStep({ id: 's2', title: 'Draft', status: 'active' }),
            planStep({ id: 's3', title: 'Review', status: 'pending' }),
          ],
        })}
      />,
    );
    const card = screen.getByTestId('plan-card');
    expect(card).toHaveAttribute('data-status', 'active');
    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.getByText('1 of 3 steps')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    expect(card).toHaveTextContent('(done)');
    expect(card).toHaveTextContent('(in progress)');
  });

  it('renders a completed plan with the complete suffix', () => {
    render(
      <PlanCard
        item={planItem({
          id: 'p3',
          steps: [
            planStep({ id: 's1', title: 'Outline', status: 'done' }),
            planStep({ id: 's2', title: 'Draft', status: 'done' }),
          ],
        })}
      />,
    );
    const card = screen.getByTestId('plan-card');
    expect(card).toHaveAttribute('data-status', 'done');
    expect(screen.getByText('Completed')).toBeInTheDocument();
    expect(screen.getByText('2 of 2 steps complete')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
  });

  it('strikes through pending steps when allCompleted is set', () => {
    render(
      <PlanCard
        item={planItem({
          id: 'p4',
          steps: [
            planStep({ id: 's1', title: 'Done step', status: 'done' }),
            planStep({ id: 's2', title: 'Leftover step', status: 'pending' }),
          ],
          allCompleted: true,
        })}
      />,
    );
    const card = screen.getByTestId('plan-card');
    expect(card).toHaveAttribute('data-status', 'done');
    expect(screen.getByText('1 of 2 steps')).toBeInTheDocument();
    const pendingRow = card.querySelector('li[data-step-status="pending"]');
    expect(pendingRow?.querySelector('p')?.className).toContain('line-through');
    const doneRow = card.querySelector('li[data-step-status="done"]');
    expect(doneRow?.querySelector('p')?.className ?? '').not.toContain('line-through');
  });

  it('renders a failed plan when any step failed', () => {
    render(
      <PlanCard
        item={planItem({
          id: 'p5',
          steps: [
            planStep({ id: 's1', title: 'Outline', status: 'done' }),
            planStep({ id: 's2', title: 'Broken step', status: 'failed' }),
            planStep({ id: 's3', title: 'Review', status: 'pending' }),
          ],
        })}
      />,
    );
    const card = screen.getByTestId('plan-card');
    expect(card).toHaveAttribute('data-status', 'failed');
    expect(screen.getByText('Blocked')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    const failedRow = card.querySelector('li[data-step-status="failed"]');
    expect(failedRow?.querySelector('p')?.className).toContain('text-destructive');
    expect(failedRow).toHaveTextContent('(failed)');
  });

  it('shows known priorities and hides unknown priority strings', () => {
    render(
      <PlanCard
        item={planItem({
          id: 'p6',
          steps: [
            planStep({ id: 's1', title: 'Urgent', status: 'pending', priority: 'high' }),
            planStep({ id: 's2', title: 'Normal', status: 'pending', priority: 'medium' }),
            planStep({ id: 's3', title: 'Relaxed', status: 'pending', priority: 'low' }),
            planStep({ id: 's4', title: 'Mystery', status: 'pending', priority: 'someday' }),
          ],
        })}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(within(items[0] as HTMLElement).getByText('high')).toBeInTheDocument();
    expect(within(items[1] as HTMLElement).getByText('medium')).toBeInTheDocument();
    expect(within(items[2] as HTMLElement).getByText('low')).toBeInTheDocument();
    expect(within(items[3] as HTMLElement).queryByText('someday')).toBeNull();
    expect(items[0]).toHaveTextContent('1.');
  });

  it('handles a plan with zero steps', () => {
    render(<PlanCard item={planItem({ id: 'p7', steps: [], allCompleted: false })} />);
    expect(screen.getByTestId('plan-card')).toHaveAttribute('data-status', 'pending');
    expect(screen.getByText('0 of 0 steps')).toBeInTheDocument();
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuemax', '0');
    expect(bar).toHaveAttribute('aria-valuenow', '0');
  });

  it('derives done for an allCompleted plan with no steps', () => {
    render(<PlanCard item={planItem({ id: 'p8', steps: [], allCompleted: true })} />);
    expect(screen.getByTestId('plan-card')).toHaveAttribute('data-status', 'done');
    expect(screen.getByText('0 of 0 steps')).toBeInTheDocument();
  });

  it('uses the custom plan title as the accessible name', () => {
    render(<PlanCard item={planItem({ id: 'p9', title: 'Build plan', steps: [] })} />);
    expect(screen.getByRole('region', { name: 'Plan: Build plan' })).toBeInTheDocument();
  });
});
