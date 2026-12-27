import { ArrowUp, FlaskConical, Paperclip, Square } from 'lucide-react';
import { useLayoutEffect, useRef, type KeyboardEvent, type SubmitEvent } from 'react';
import { TASK_SCENARIOS, type TaskScenario } from '../../api/types';
import { cn } from '../../lib/cn';

const SCENARIO_LABELS: Record<TaskScenario, string> = {
  happy: 'Scenario: happy path',
  slow_start: 'Scenario: slow start',
  burst: 'Scenario: 2,000-delta burst',
  tool_error: 'Scenario: tool error',
  drop: 'Scenario: stream drop',
  long_history: 'Scenario: reorder + duplicates',
};

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  running: boolean;
  onStop: () => void;
  /** Mock-backend stream profile sent as `scenario` on `POST api/tasks`. */
  scenario: TaskScenario;
  onScenarioChange: (scenario: TaskScenario) => void;
}

export function Composer({
  value,
  onChange,
  onSubmit,
  running,
  onStop,
  scenario,
  onScenarioChange,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const canSend = value.trim().length > 0 && !running;

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${String(Math.min(el.scrollHeight, 208))}px`;
  }, [value]);

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (canSend) onSubmit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (canSend) onSubmit();
    }
  };

  return (
    <div className="border-t border-border/70 bg-background/85 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:px-6">
      <form
        onSubmit={handleSubmit}
        data-testid="composer"
        className={cn(
          'mx-auto w-full max-w-3xl rounded-2xl border bg-card shadow-sm transition-colors focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-ring/20',
          running ? 'border-primary/35' : 'border-border',
        )}
      >
        <label htmlFor="composer-input" className="sr-only">
          Message Energent
        </label>
        <textarea
          id="composer-input"
          ref={textareaRef}
          data-testid="composer-input"
          value={value}
          onChange={(event) => { onChange(event.target.value); }}
          onKeyDown={handleKeyDown}
          rows={1}
          placeholder={running ? 'Energent is working — stop the run or wait for it to finish…' : 'Ask Energent to do something…'}
          className="scrollbar-thin block max-h-52 w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[0.9375rem] leading-relaxed outline-none placeholder:text-muted-foreground/70"
        />

        <div className="flex flex-wrap items-center gap-2 px-3 pb-2.5 sm:flex-nowrap">
          <div className="flex min-w-0 items-center gap-1.5">
            <label
              title="Mock backend profile for the next run (POST api/tasks scenario)"
              className="inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-border bg-background px-1.5 py-1 text-xs text-muted-foreground transition-colors focus-within:border-primary/50"
            >
              <FlaskConical size={13} className="shrink-0 text-primary" aria-hidden="true" />
              <span className="sr-only">Mock scenario for the next run</span>
              <select
                data-testid="scenario-select"
                aria-label="Mock scenario for the next run"
                value={scenario}
                onChange={(event) => {
                  onScenarioChange(event.target.value as TaskScenario);
                }}
                disabled={running}
                className="max-w-[13.5rem] cursor-pointer truncate bg-transparent py-0.5 pr-0.5 text-xs font-medium text-foreground outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                {TASK_SCENARIOS.map((option) => (
                  <option key={option} value={option}>
                    {SCENARIO_LABELS[option]}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              disabled
              title="Attachments are not part of this contract"
              aria-label="Attach files (not available)"
              className="grid h-7 w-7 shrink-0 cursor-not-allowed place-items-center rounded-lg text-muted-foreground/50"
            >
              <Paperclip size={14} aria-hidden="true" />
            </button>
          </div>

          <span className="ml-auto hidden text-[11px] text-muted-foreground md:inline">Enter to send · Shift+Enter for newline</span>

          {running ? (
            <button
              type="button"
              onClick={onStop}
              data-testid="composer-stop"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-destructive/35 bg-destructive/10 px-3.5 py-2 text-sm font-medium text-destructive transition-colors hover:bg-destructive/15"
            >
              <Square size={13} fill="currentColor" aria-hidden="true" /> Stop
            </button>
          ) : (
            <button
              type="submit"
              data-testid="composer-send"
              disabled={!canSend}
              aria-label="Send message"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground shadow-2xs transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ArrowUp size={15} aria-hidden="true" /> Send
            </button>
          )}
        </div>
      </form>
      <p className="mx-auto mt-2 max-w-3xl text-center text-[10.5px] text-muted-foreground/80">
        Energent can make mistakes — review deliverables before acting on them. Lab build on the official mock backend.
      </p>
    </div>
  );
}
