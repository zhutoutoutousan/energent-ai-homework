import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { questionItem, questionSpec } from '../../../test/factories';
import { useRunStore } from '../../run/runStore';
import { QuestionCard } from './QuestionCard';

const ANSWERS_KEY = 'energent:question-answers';

beforeEach(() => {
  localStorage.clear();
  useRunStore.getState().resetAll();
});

describe('QuestionCard', () => {
  it('renders a single-select question as a radio group with submit disabled until chosen', async () => {
    const user = userEvent.setup();
    render(
      <QuestionCard
        item={questionItem({
          id: 'q1',
          questions: [
            questionSpec({
              header: 'Leg design',
              question: 'Which leg mechanism?',
              options: [
                { label: 'Jansen linkage', description: 'Simple and printable' },
                { label: 'Wheel-leg hybrid' },
              ],
            }),
          ],
        })}
      />,
    );
    const card = screen.getByTestId('question-card');
    expect(card).toHaveAttribute('data-answered', 'false');
    expect(card).toHaveAccessibleName('Question: Which leg mechanism?');
    expect(screen.getByText('Needs your input')).toBeInTheDocument();
    expect(screen.getByText('Leg design')).toBeInTheDocument();
    const group = screen.getByRole('radiogroup', { name: 'Which leg mechanism?' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios[0]).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Simple and printable')).toBeInTheDocument();

    const submit = screen.getByTestId('question-submit');
    expect(submit).toBeDisabled();
    await user.click(submit);
    expect(useRunStore.getState().answers['q1']).toBeUndefined();

    await user.click(radios[0] as HTMLElement);
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
    expect(radios[1]).toHaveAttribute('aria-checked', 'false');
    expect(submit).toBeEnabled();

    await user.click(radios[1] as HTMLElement);
    expect(radios[0]).toHaveAttribute('aria-checked', 'false');
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');

    // Clicking the selected option again clears the selection.
    await user.click(radios[1] as HTMLElement);
    expect(radios[1]).toHaveAttribute('aria-checked', 'false');
    expect(submit).toBeDisabled();
  });

  it('submits a single-select answer, flips to the answered display and persists locally', async () => {
    const user = userEvent.setup();
    render(
      <QuestionCard
        item={questionItem({
          id: 'q2',
          questions: [
            questionSpec({
              question: 'Which leg mechanism?',
              options: [{ label: 'Jansen linkage' }, { label: 'Wheel-leg hybrid' }],
            }),
          ],
        })}
      />,
    );
    await user.click(screen.getByRole('radio', { name: 'Wheel-leg hybrid' }));
    await user.click(screen.getByTestId('question-submit'));

    const card = screen.getByTestId('question-card');
    expect(card).toHaveAttribute('data-answered', 'true');
    expect(card).toHaveAccessibleName('Answered question: Which leg mechanism?');
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByText('Your answer')).toBeInTheDocument();
    expect(screen.getByTestId('question-answer')).toHaveTextContent('Wheel-leg hybrid');
    expect(screen.queryByRole('button', { name: /Send answer/ })).toBeNull();

    expect(useRunStore.getState().answers['q2']).toEqual([
      { question: 'Which leg mechanism?', answers: ['Wheel-leg hybrid'] },
    ]);
    const stored: unknown = JSON.parse(localStorage.getItem(ANSWERS_KEY) ?? 'null');
    expect(stored).toEqual({ q2: [{ question: 'Which leg mechanism?', answers: ['Wheel-leg hybrid'] }] });
  });

  it('supports multi-select checkboxes and stores multiple answers', async () => {
    const user = userEvent.setup();
    render(
      <QuestionCard
        item={questionItem({
          id: 'q3',
          questions: [
            questionSpec({
              question: 'Which deliverables?',
              multiSelect: true,
              options: [{ label: 'STEP' }, { label: '3MF' }, { label: 'PNG' }],
            }),
          ],
        })}
      />,
    );
    // The fieldset implicitly exposes role "group" as well, so pick the inner one.
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    await user.click(boxes[0] as HTMLElement);
    await user.click(boxes[1] as HTMLElement);
    expect(boxes[0]).toHaveAttribute('aria-checked', 'true');
    expect(boxes[1]).toHaveAttribute('aria-checked', 'true');
    expect(boxes[2]).toHaveAttribute('aria-checked', 'false');

    // Uncheck the first one — only the remaining selection is submitted.
    await user.click(boxes[0] as HTMLElement);
    expect(boxes[0]).toHaveAttribute('aria-checked', 'false');

    await user.click(screen.getByTestId('question-submit'));
    expect(screen.getByTestId('question-card')).toHaveAttribute('data-answered', 'true');
    expect(screen.getByTestId('question-answer')).toHaveTextContent('3MF');
  });

  it('accepts a free-text "other" answer and trims whitespace', async () => {
    const user = userEvent.setup();
    render(
      <QuestionCard
        item={questionItem({
          id: 'q4',
          questions: [questionSpec({ question: 'Anything else?', options: [] })],
        })}
      />,
    );
    const textarea = screen.getByPlaceholderText('Anything else the agent should know…');
    const submit = screen.getByTestId('question-submit');
    expect(submit).toBeDisabled();
    expect(screen.getAllByText('Your answer').length).toBeGreaterThan(0);

    await user.type(textarea, '   ');
    expect(submit).toBeDisabled();

    await user.clear(textarea);
    await user.type(textarea, '  Use aluminium 6061  ');
    expect(submit).toBeEnabled();
    await user.click(submit);

    expect(screen.getByTestId('question-answer')).toHaveTextContent('Use aluminium 6061');
    expect(useRunStore.getState().answers['q4']).toEqual([
      { question: 'Anything else?', answers: ['Use aluminium 6061'] },
    ]);
  });

  it('combines a selected option with a free-text answer', async () => {
    const user = userEvent.setup();
    render(
      <QuestionCard
        item={questionItem({
          id: 'q5',
          questions: [
            questionSpec({
              question: 'Which deliverables?',
              multiSelect: true,
              options: [{ label: 'STEP' }, { label: '3MF' }],
            }),
          ],
        })}
      />,
    );
    await user.click(screen.getByRole('checkbox', { name: 'STEP' }));
    await user.type(screen.getByPlaceholderText('Anything else the agent should know…'), 'plus a drawing');
    await user.click(screen.getByTestId('question-submit'));
    expect(screen.getByTestId('question-answer')).toHaveTextContent('STEP, plus a drawing');
  });

  it('handles multiple questions and shows the question text for each answered record', async () => {
    const user = userEvent.setup();
    render(
      <QuestionCard
        item={questionItem({
          id: 'q6',
          questions: [
            questionSpec({
              question: 'Material?',
              options: [{ label: 'Steel' }, { label: 'Aluminium' }],
            }),
            questionSpec({
              question: 'Finish?',
              multiSelect: true,
              options: [{ label: 'Anodised' }, { label: 'Raw' }],
            }),
          ],
        })}
      />,
    );
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    // The second question's text is visible (legend + label) when there are multiple questions.
    expect(screen.getAllByText('Finish?').length).toBe(2);

    await user.click(screen.getByRole('radio', { name: 'Aluminium' }));
    await user.click(screen.getByRole('checkbox', { name: 'Anodised' }));
    await user.click(screen.getByTestId('question-submit'));

    const answer = screen.getByTestId('question-answer');
    expect(answer).toHaveTextContent('Material?');
    expect(answer).toHaveTextContent('Aluminium');
    expect(answer).toHaveTextContent('Finish?');
    expect(answer).toHaveTextContent('Anodised');
    expect(useRunStore.getState().answers['q6']).toEqual([
      { question: 'Material?', answers: ['Aluminium'] },
      { question: 'Finish?', answers: ['Anodised'] },
    ]);
  });

  it('allows submitting when only some questions were answered', async () => {
    const user = userEvent.setup();
    render(
      <QuestionCard
        item={questionItem({
          id: 'q7',
          questions: [
            questionSpec({ question: 'First?', options: [{ label: 'Yes' }] }),
            questionSpec({ question: 'Second?', options: [{ label: 'No' }] }),
          ],
        })}
      />,
    );
    await user.click(screen.getByRole('radio', { name: 'Yes' }));
    await user.click(screen.getByTestId('question-submit'));
    expect(useRunStore.getState().answers['q7']).toEqual([{ question: 'First?', answers: ['Yes'] }]);
    expect(screen.getByTestId('question-answer')).not.toHaveTextContent('Second?');
  });

  it('shows answers supplied on the item directly without interacting', () => {
    render(
      <QuestionCard
        item={questionItem({
          id: 'q8',
          questions: [questionSpec({ question: 'Proceed?', options: [{ label: 'Yes' }] })],
          answers: [{ question: 'Proceed?', answers: ['Yes'] }],
        })}
      />,
    );
    const card = screen.getByTestId('question-card');
    expect(card).toHaveAttribute('data-answered', 'true');
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByTestId('question-answer')).toHaveTextContent('Yes');
  });

  it('restores locally persisted answers from the run store after remount', async () => {
    const user = userEvent.setup();
    const item = questionItem({
      id: 'q9',
      questions: [questionSpec({ question: 'Remember me?', options: [{ label: 'Sure' }] })],
    });
    const first = render(<QuestionCard item={item} />);
    await user.click(screen.getByRole('radio', { name: 'Sure' }));
    await user.click(screen.getByTestId('question-submit'));
    expect(screen.getByTestId('question-card')).toHaveAttribute('data-answered', 'true');
    first.unmount();

    render(<QuestionCard item={item} />);
    expect(screen.getByTestId('question-card')).toHaveAttribute('data-answered', 'true');
    expect(screen.getByTestId('question-answer')).toHaveTextContent('Sure');
  });

  it('renders answered state seeded directly in the run store', () => {
    useRunStore.getState().answerQuestion('q10', [{ question: 'Seeded?', answers: ['Yes'] }]);
    render(
      <QuestionCard
        item={questionItem({
          id: 'q10',
          questions: [questionSpec({ question: 'Seeded?', options: [{ label: 'Yes' }] })],
        })}
      />,
    );
    expect(screen.getByTestId('question-card')).toHaveAttribute('data-answered', 'true');
    expect(screen.getByTestId('question-answer')).toHaveTextContent('Yes');
  });

  it('treats an empty answers array on the item as unanswered', () => {
    render(
      <QuestionCard
        item={questionItem({
          id: 'q11',
          questions: [questionSpec({ question: 'Still open?', options: [{ label: 'Yes' }] })],
          answers: [],
        })}
      />,
    );
    expect(screen.getByTestId('question-card')).toHaveAttribute('data-answered', 'false');
    expect(screen.getByRole('radio', { name: 'Yes' })).toBeInTheDocument();
  });

  it('renders gracefully when the question list is empty', () => {
    render(<QuestionCard item={questionItem({ id: 'q12', title: 'Clarify', questions: [] })} />);
    const card = screen.getByTestId('question-card');
    expect(card).toHaveAccessibleName('Question: Clarify');
    expect(screen.getByTestId('question-submit')).toBeDisabled();
  });
});
