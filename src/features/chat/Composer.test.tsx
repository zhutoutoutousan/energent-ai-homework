import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { TaskScenario } from '../../api/types';
import { Composer } from './Composer';

interface HarnessProps {
  initialValue?: string;
  initialScenario?: TaskScenario;
  running?: boolean;
  onSubmit?: () => void;
  onStop?: () => void;
  onScenarioChange?: (scenario: TaskScenario) => void;
  onChangeSpy?: (value: string) => void;
}

function Harness({
  initialValue = '',
  initialScenario = 'happy',
  running = false,
  onSubmit = () => undefined,
  onStop = () => undefined,
  onScenarioChange = () => undefined,
  onChangeSpy = () => undefined,
}: HarnessProps) {
  const [value, setValue] = useState(initialValue);
  const [scenario, setScenario] = useState<TaskScenario>(initialScenario);
  return (
    <Composer
      value={value}
      onChange={(next) => {
        setValue(next);
        onChangeSpy(next);
      }}
      onSubmit={onSubmit}
      running={running}
      onStop={onStop}
      scenario={scenario}
      onScenarioChange={(next) => {
        setScenario(next);
        onScenarioChange(next);
      }}
    />
  );
}

describe('Composer', () => {
  it('renders the textarea with a label and a disabled send button while empty', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Message Energent');
    expect(input).toBe(screen.getByTestId('composer-input'));
    expect(input).toHaveAttribute('placeholder', 'Ask Energent to do something…');
    const send = screen.getByTestId('composer-send');
    expect(send).toHaveAccessibleName('Send message');
    expect(send).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Attach files (not available)' })).toBeDisabled();
  });

  it('enables Send once text is typed and submits on click', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onChangeSpy = vi.fn();
    render(<Harness onSubmit={onSubmit} onChangeSpy={onChangeSpy} />);
    const input = screen.getByTestId('composer-input');
    await user.type(input, 'Build a robot');
    expect(onChangeSpy).toHaveBeenLastCalledWith('Build a robot');
    expect(input).toHaveValue('Build a robot');
    const send = screen.getByTestId('composer-send');
    expect(send).toBeEnabled();
    await user.click(send);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('treats whitespace-only input as empty and never submits it', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    const input = screen.getByTestId('composer-input');
    await user.type(input, '    ');
    expect(screen.getByTestId('composer-send')).toBeDisabled();
    await user.keyboard('{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits on Enter without Shift', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    await user.type(screen.getByTestId('composer-input'), 'Ship it{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('inserts a newline on Shift+Enter without submitting', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    const input = screen.getByTestId('composer-input');
    await user.type(input, 'line one{Shift>}{Enter}{/Shift}line two');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(input).toHaveValue('line one\nline two');
  });

  it('ignores Enter when the input is empty', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    await user.click(screen.getByTestId('composer-input'));
    await user.keyboard('{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits the form via a submit event when there is content', () => {
    const onSubmit = vi.fn();
    render(<Harness initialValue="Form submit" onSubmit={onSubmit} />);
    fireEvent.submit(screen.getByTestId('composer'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('does not submit the form while running', () => {
    const onSubmit = vi.fn();
    render(<Harness initialValue="Blocked" running onSubmit={onSubmit} />);
    fireEvent.submit(screen.getByTestId('composer'));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('lists all scenario options and reports scenario changes', async () => {
    const user = userEvent.setup();
    const onScenarioChange = vi.fn();
    render(<Harness onScenarioChange={onScenarioChange} />);
    const select = screen.getByTestId('scenario-select');
    expect(select).toHaveAccessibleName('Mock scenario for the next run');
    expect(select).toHaveValue('happy');
    const labels = within(select)
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(labels).toEqual([
      'Scenario: happy path',
      'Scenario: slow start',
      'Scenario: 2,000-delta burst',
      'Scenario: tool error',
      'Scenario: stream drop',
      'Scenario: reorder + duplicates',
    ]);

    await user.selectOptions(select, 'slow_start');
    expect(onScenarioChange).toHaveBeenLastCalledWith('slow_start');
    expect(select).toHaveValue('slow_start');

    await user.selectOptions(select, 'long_history');
    expect(onScenarioChange).toHaveBeenLastCalledWith('long_history');
    expect(onScenarioChange).toHaveBeenCalledTimes(2);
  });

  it('renders a Stop button while running, disables the scenario select and blocks Enter submit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onStop = vi.fn();
    render(<Harness initialValue="Draft while running" running onSubmit={onSubmit} onStop={onStop} />);
    expect(screen.queryByTestId('composer-send')).toBeNull();
    const stop = screen.getByTestId('composer-stop');
    expect(stop).toHaveTextContent('Stop');
    expect(screen.getByTestId('scenario-select')).toBeDisabled();
    expect(screen.getByTestId('composer-input')).toHaveAttribute(
      'placeholder',
      'Energent is working — stop the run or wait for it to finish…',
    );
    await user.click(screen.getByTestId('composer-input'));
    await user.keyboard('{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    await user.click(stop);
    expect(onStop).toHaveBeenCalledTimes(1);
  });
});
