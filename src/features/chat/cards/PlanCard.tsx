import { CheckCircle2, Circle, ListChecks, Loader2, XCircle } from 'lucide-react';
import { cn } from '../../../lib/cn';
import type { PlanItem, PlanStepStatus } from '../../events/timelineTypes';

type PlanStatus = 'pending' | 'active' | 'done' | 'failed';

const STATUS_LABEL: Record<PlanStatus, string> = {
  pending: 'Queued',
  active: 'In progress',
  done: 'Completed',
  failed: 'Blocked',
};

const STEP_SR: Record<PlanStepStatus, string> = {
  pending: 'pending',
  active: 'in progress',
  done: 'done',
  failed: 'failed',
};

const PRIORITY_LABEL: Record<string, string> = {
  high: 'High priority',
  medium: 'Medium priority',
  low: 'Low priority',
};

function derivePlanStatus(item: PlanItem): PlanStatus {
  if (item.steps.some((step) => step.status === 'failed')) return 'failed';
  if (item.allCompleted || (item.steps.length > 0 && item.steps.every((step) => step.status === 'done'))) return 'done';
  if (item.steps.some((step) => step.status === 'active' || step.status === 'done')) return 'active';
  return 'pending';
}

function StepIcon({ status }: { status: PlanStepStatus }) {
  switch (status) {
    case 'done':
      return <CheckCircle2 size={16} className="text-success" aria-hidden="true" />;
    case 'active':
      return <Loader2 size={16} className="animate-spin text-primary" aria-hidden="true" />;
    case 'failed':
      return <XCircle size={16} className="text-destructive" aria-hidden="true" />;
    default:
      return <Circle size={16} className="text-muted-foreground/50" aria-hidden="true" />;
  }
}

export function PlanCard({ item }: { item: PlanItem }) {
  const status = derivePlanStatus(item);
  const done = item.steps.filter((step) => step.status === 'done').length;
  const total = item.steps.length;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;

  const badgeTone =
    status === 'done'
      ? 'bg-success/15 text-success'
      : status === 'failed'
        ? 'bg-destructive/15 text-destructive'
        : status === 'active'
          ? 'bg-primary/15 text-primary'
          : 'bg-muted text-muted-foreground';

  return (
    <section
      data-testid="plan-card"
      data-status={status}
      aria-label={`Plan: ${item.title}`}
      className="rounded-2xl border border-border/70 bg-card p-4 shadow-2xs"
    >
      <header className="flex items-center gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
          <ListChecks size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-outfit text-sm font-semibold tracking-tight">{item.title}</h3>
          <p className="text-xs text-muted-foreground">
            {done} of {total} steps{done === total && total > 0 ? ' complete' : ''}
          </p>
        </div>
        <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium', badgeTone)}>
          {status === 'active' ? <span className="ev-pulse-dot h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" /> : null}
          {STATUS_LABEL[status]}
        </span>
      </header>

      <div
        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-label="Plan progress"
      >
        <div
          className={cn(
            'h-full rounded-full transition-[width] duration-300',
            status === 'failed' ? 'bg-destructive' : status === 'done' ? 'bg-success' : 'bg-primary',
          )}
          style={{ width: `${String(percent)}%` }}
        />
      </div>

      <ol className="mt-3.5 space-y-2.5">
        {item.steps.map((step, index) => (
          <li key={step.id} data-step-status={step.status} className="flex items-start gap-2.5">
            <span className="mt-0.5 shrink-0">
              <StepIcon status={step.status} />
            </span>
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  'text-sm leading-snug',
                  step.status === 'pending' && item.allCompleted && 'text-muted-foreground line-through decoration-muted-foreground/40',
                  step.status === 'pending' && !item.allCompleted && 'text-muted-foreground',
                  step.status === 'failed' && 'font-medium text-destructive',
                )}
              >
                <span className="mr-1.5 text-xs tabular-nums text-muted-foreground">{String(index + 1)}.</span>
                {step.title}
                <span className="sr-only"> ({STEP_SR[step.status]})</span>
                {step.priority && PRIORITY_LABEL[step.priority] ? (
                  <span className="ml-2 rounded bg-muted px-1.5 py-0.5 align-middle text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                    {step.priority}
                  </span>
                ) : null}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
