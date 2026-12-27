import { Check, CircleHelp, Send } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../../../lib/cn';
import type { QuestionAnswerRecord, QuestionItem, QuestionSpec } from '../../events/timelineTypes';
import { useRunStore } from '../../run/runStore';

function buildRecords(
  questions: readonly QuestionSpec[],
  selections: Record<number, string[]>,
  others: Record<number, string>,
): QuestionAnswerRecord[] {
  const records: QuestionAnswerRecord[] = [];
  questions.forEach((spec, index) => {
    const values = [...(selections[index] ?? [])];
    const other = (others[index] ?? '').trim();
    if (other.length > 0) values.push(other);
    if (values.length > 0) records.push({ question: spec.question, answers: values });
  });
  return records;
}

function OptionRow({
  label,
  description,
  selected,
  multi,
  onToggle,
}: {
  label: string;
  description?: string | undefined;
  selected: boolean;
  multi: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role={multi ? 'checkbox' : 'radio'}
      aria-checked={selected}
      onClick={onToggle}
      className={cn(
        'flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors',
        selected
          ? 'border-primary bg-primary/8 ring-1 ring-primary/40'
          : 'border-border bg-background hover:border-primary/40 hover:bg-primary/5',
      )}
    >
      <span
        className={cn(
          'mt-0.5 grid h-4 w-4 shrink-0 place-items-center border',
          multi ? 'rounded' : 'rounded-full',
          selected ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40',
        )}
        aria-hidden="true"
      >
        {selected ? multi ? <Check size={11} /> : <span className="h-1.5 w-1.5 rounded-full bg-primary-foreground" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium leading-snug">{label}</span>
        {description ? <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span> : null}
      </span>
    </button>
  );
}

export function QuestionCard({ item }: { item: QuestionItem }) {
  const storedAnswers = useRunStore((state) => state.answers[item.id]);
  const answerQuestion = useRunStore((state) => state.answerQuestion);
  const [selections, setSelections] = useState<Record<number, string[]>>({});
  const [others, setOthers] = useState<Record<number, string>>({});

  const answers = item.answers ?? storedAnswers;
  const firstQuestion = item.questions[0];

  if (answers && answers.length > 0) {
    return (
      <section
        data-testid="question-card"
        data-answered="true"
        aria-label={`Answered question: ${firstQuestion?.question ?? item.title}`}
        className="rounded-2xl border border-border/70 bg-card p-4 shadow-2xs"
      >
        <header className="flex items-start gap-2.5">
          <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-success/15 text-success" aria-hidden="true">
            <Check size={15} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium leading-snug">{firstQuestion?.question ?? item.title}</p>
            <p className="mt-1 text-xs text-muted-foreground">Your answer</p>
          </div>
        </header>
        <div className="mt-3 space-y-2 rounded-xl bg-success/10 px-3.5 py-2.5 text-sm" data-testid="question-answer">
          {answers.map((record) => (
            <div key={record.question}>
              {item.questions.length > 1 ? (
                <p className="text-xs font-medium text-muted-foreground">{record.question}</p>
              ) : null}
              <p className="font-medium whitespace-pre-wrap text-foreground">{record.answers.join(', ')}</p>
            </div>
          ))}
        </div>
      </section>
    );
  }

  const toggle = (questionIndex: number, spec: QuestionSpec, label: string): void => {
    setSelections((prev) => {
      const current = prev[questionIndex] ?? [];
      if (spec.multiSelect) {
        const next = current.includes(label) ? current.filter((value) => value !== label) : [...current, label];
        return { ...prev, [questionIndex]: next };
      }
      return { ...prev, [questionIndex]: current.includes(label) ? [] : [label] };
    });
  };

  const records = buildRecords(item.questions, selections, others);
  const canSubmit = records.length > 0;

  const handleSubmit = (): void => {
    if (!canSubmit) return;
    answerQuestion(item.id, records);
  };

  return (
    <section
      data-testid="question-card"
      data-answered="false"
      aria-label={`Question: ${firstQuestion?.question ?? item.title}`}
      className="rounded-2xl border border-primary/25 bg-card p-4 shadow-2xs"
    >
      <header className="flex items-start gap-2.5">
        <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-primary/12 text-primary" aria-hidden="true">
          <CircleHelp size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold tracking-wide text-primary uppercase">Needs your input</p>
          {firstQuestion ? (
            <h3 className="mt-0.5 text-sm leading-snug font-semibold">{firstQuestion.question}</h3>
          ) : null}
        </div>
      </header>

      <div className="mt-3.5 space-y-4">
        {item.questions.map((spec, questionIndex) => {
          const selectedValues = selections[questionIndex] ?? [];
          return (
            <fieldset key={`${spec.question}-${String(questionIndex)}`} className="space-y-2">
              <legend className="sr-only">{spec.question}</legend>
              {spec.header ? (
                <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{spec.header}</p>
              ) : null}
              {item.questions.length > 1 && questionIndex > 0 ? (
                <p className="text-sm font-medium leading-snug">{spec.question}</p>
              ) : null}
              <div
                role={spec.multiSelect ? 'group' : 'radiogroup'}
                aria-label={spec.question}
                className="space-y-2"
              >
                {spec.options.map((option) => (
                  <OptionRow
                    key={option.label}
                    label={option.label}
                    description={option.description}
                    selected={selectedValues.includes(option.label)}
                    multi={spec.multiSelect}
                    onToggle={() => { toggle(questionIndex, spec, option.label); }}
                  />
                ))}
              </div>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">
                  {spec.options.length > 0 ? 'Or describe your own answer' : 'Your answer'}
                </span>
                <textarea
                  value={others[questionIndex] ?? ''}
                  onChange={(event) => {
                    const value = event.target.value;
                    setOthers((prev) => ({ ...prev, [questionIndex]: value }));
                  }}
                  rows={2}
                  placeholder="Anything else the agent should know…"
                  className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/70 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                />
              </label>
            </fieldset>
          );
        })}
      </div>

      <div className="mt-3.5 flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">Your answer is saved locally on this device.</span>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!canSubmit}
          data-testid="question-submit"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send size={13} aria-hidden="true" /> Send answer
        </button>
      </div>
    </section>
  );
}
