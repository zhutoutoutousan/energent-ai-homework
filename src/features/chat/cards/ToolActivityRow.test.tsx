import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { toolItem } from '../../../test/factories';
import { ToolActivityRow } from './ToolActivityRow';

describe('ToolActivityRow', () => {
  it('renders item attributes, label and status and starts collapsed', () => {
    render(<ToolActivityRow item={toolItem({ id: 'tool:1', action: 'command', label: 'Run tests', status: 'running' })} />);
    const row = screen.getByTestId('tool-row');
    expect(row).toHaveAttribute('data-item-id', 'tool:1');
    expect(row).toHaveAttribute('data-action', 'command');
    expect(row).toHaveAttribute('data-status', 'running');
    const toggle = screen.getByTestId('tool-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).not.toHaveAttribute('aria-controls');
    expect(row).toHaveTextContent('running');
    expect(screen.queryByTestId('tool-details')).toBeNull();
  });

  it('expands and collapses the details panel', async () => {
    const user = userEvent.setup();
    render(<ToolActivityRow item={toolItem({ id: 'tool:2', action: 'command', label: 'Run tests', command: 'npm test' })} />);
    const toggle = screen.getByTestId('tool-toggle');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panelId = toggle.getAttribute('aria-controls');
    expect(panelId).toBeTruthy();
    const panel = screen.getByTestId('tool-details');
    expect(panel).toHaveAttribute('id', panelId);
    expect(panel).toHaveTextContent('Command');
    expect(panel).toHaveTextContent('npm test');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('tool-details')).toBeNull();
  });

  it('renders command, output, result, paths, url and duration details', async () => {
    const user = userEvent.setup();
    render(
      <ToolActivityRow
        item={toolItem({
          id: 'tool:3',
          action: 'read',
          label: 'Read config',
          status: 'done',
          command: 'cat config.json',
          output: '{"ok":true}',
          resultText: 'Read 1 file',
          paths: ['/src/a.ts', '/src/b.ts'],
          url: 'https://example.test/artifact',
          durationMs: 1500,
        })}
      />,
    );
    const row = screen.getByTestId('tool-row');
    expect(row).toHaveAttribute('data-status', 'done');
    expect(row).toHaveTextContent('1.5 s');
    await user.click(screen.getByTestId('tool-toggle'));
    const panel = screen.getByTestId('tool-details');
    expect(panel).toHaveTextContent('Command');
    expect(panel).toHaveTextContent('$ cat config.json');
    expect(panel).toHaveTextContent('Output');
    expect(panel).toHaveTextContent('{"ok":true}');
    expect(panel).toHaveTextContent('Result');
    expect(panel).toHaveTextContent('Read 1 file');
    expect(panel).toHaveTextContent('Paths');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['/src/a.ts', '/src/b.ts']);
    const link = screen.getByRole('link', { name: 'https://example.test/artifact' });
    expect(link).toHaveAttribute('href', 'https://example.test/artifact');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('renders an unsafe tool URL as plain text instead of a link', async () => {
    const user = userEvent.setup();
    render(
      <ToolActivityRow
        item={toolItem({
          id: 'tool:unsafe',
          action: 'present',
          label: 'Present',
          url: 'javascript:alert(1)',
        })}
      />,
    );
    await user.click(screen.getByTestId('tool-toggle'));
    const panel = screen.getByTestId('tool-details');
    expect(panel.querySelectorAll('a[href]')).toHaveLength(0);
    expect(screen.getByTestId('tool-url-unsafe')).toHaveTextContent('javascript:alert(1)');
  });

  it('renders the failed state with red styling and error text', async () => {
    const user = userEvent.setup();
    render(
      <ToolActivityRow
        item={toolItem({
          id: 'tool:4',
          action: 'command',
          label: 'Build model',
          status: 'failed',
          resultText: 'segfault',
        })}
      />,
    );
    const row = screen.getByTestId('tool-row');
    expect(row.className).toContain('border-destructive/35');
    expect(row).toHaveTextContent('failed');
    await user.click(screen.getByTestId('tool-toggle'));
    const panel = screen.getByTestId('tool-details');
    expect(panel).toHaveTextContent('Error');
    expect(panel).not.toHaveTextContent('Result');
    expect(panel).toHaveTextContent('segfault');
    expect(panel.querySelector('pre')?.className).toContain('text-destructive');
  });

  it('shows a placeholder when no details were recorded', async () => {
    const user = userEvent.setup();
    render(<ToolActivityRow item={toolItem({ id: 'tool:5', action: 'skill', label: 'Load skill', detail: 'skill_completed' })} />);
    const toggle = screen.getByTestId('tool-toggle');
    expect(toggle).not.toHaveAttribute('aria-controls');
    await user.click(toggle);
    expect(screen.getByTestId('tool-details')).toHaveTextContent(
      'No details were recorded for this call (skill_completed).',
    );
  });

  it('hides empty output and empty path lists', async () => {
    const user = userEvent.setup();
    render(<ToolActivityRow item={toolItem({ id: 'tool:6', action: 'present', label: 'Present', output: '', paths: [] })} />);
    await user.click(screen.getByTestId('tool-toggle'));
    const panel = screen.getByTestId('tool-details');
    expect(panel).not.toHaveTextContent('Output');
    expect(panel).not.toHaveTextContent('Path');
  });

  it('renders a single path label as Path', async () => {
    const user = userEvent.setup();
    render(<ToolActivityRow item={toolItem({ id: 'tool:7', action: 'read', label: 'Read file', paths: ['/only/one.ts'] })} />);
    await user.click(screen.getByTestId('tool-toggle'));
    const panel = screen.getByTestId('tool-details');
    expect(panel).toHaveTextContent('Path');
    expect(panel).toHaveTextContent('/only/one.ts');
  });

  it('formats sub-second and minute durations', () => {
    const { rerender } = render(
      <ToolActivityRow item={toolItem({ id: 'tool:8', label: 'Quick', durationMs: 250 })} />,
    );
    expect(screen.getByTestId('tool-row')).toHaveTextContent('250 ms');
    rerender(<ToolActivityRow item={toolItem({ id: 'tool:8', label: 'Quick', durationMs: 65_000 })} />);
    expect(screen.getByTestId('tool-row')).toHaveTextContent('1m 05s');
    rerender(<ToolActivityRow item={toolItem({ id: 'tool:8', label: 'Quick' })} />);
    expect(screen.getByTestId('tool-row')).not.toHaveTextContent(' ms');
  });

  it('uses the default tool icon fallback for unknown actions without crashing', () => {
    render(<ToolActivityRow item={toolItem({ id: 'tool:9', action: 'custom_action', label: 'Custom' })} />);
    expect(screen.getByTestId('tool-row')).toHaveAttribute('data-action', 'custom_action');
    expect(screen.getByText('Custom')).toBeInTheDocument();
  });
});
