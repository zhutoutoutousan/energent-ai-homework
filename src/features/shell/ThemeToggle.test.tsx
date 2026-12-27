import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { setThemePreference, THEME_STORAGE_KEY } from '../../app/theme';
import { ThemeCycleButton, ThemeToggle } from './ThemeToggle';

function resetTheme(): void {
  localStorage.clear();
  setThemePreference('system');
  document.documentElement.classList.remove('dark', 'light');
}

beforeEach(() => {
  resetTheme();
});

describe('ThemeToggle', () => {
  it('renders light, dark and system options with system pressed by default', () => {
    render(<ThemeToggle />);
    const group = screen.getByTestId('theme-toggle');
    expect(group).toHaveAttribute('role', 'group');
    expect(group).toHaveAccessibleName('Theme');
    const light = screen.getByRole('button', { name: 'Light' });
    const dark = screen.getByRole('button', { name: 'Dark' });
    const system = screen.getByRole('button', { name: 'System' });
    expect(light).toHaveAttribute('aria-pressed', 'false');
    expect(dark).toHaveAttribute('aria-pressed', 'false');
    expect(system).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement).toHaveClass('light');
    expect(document.documentElement).not.toHaveClass('dark');
  });

  it('applies the dark theme, updates the .dark class and persists the preference', async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);
    await user.click(screen.getByRole('button', { name: 'Dark' }));
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'false');
    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement).not.toHaveClass('light');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('switches back to light and persists it', async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);
    await user.click(screen.getByRole('button', { name: 'Dark' }));
    await user.click(screen.getByRole('button', { name: 'Light' }));
    expect(screen.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement).toHaveClass('light');
    expect(document.documentElement).not.toHaveClass('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('returns to system preference', async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);
    await user.click(screen.getByRole('button', { name: 'Dark' }));
    await user.click(screen.getByRole('button', { name: 'System' }));
    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('system');
    // matchMedia stub reports no dark scheme preference, so system resolves to light.
    expect(document.documentElement).not.toHaveClass('dark');
    expect(document.documentElement).toHaveClass('light');
  });
});

describe('ThemeCycleButton', () => {
  it('cycles light → dark → system → light with labels and storage updates', async () => {
    const user = userEvent.setup();
    render(<ThemeCycleButton />);
    const button = screen.getByTestId('theme-cycle');
    expect(button).toHaveAccessibleName('Theme: system. Switch theme');

    await user.click(button);
    expect(button).toHaveAccessibleName('Theme: light. Switch theme');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement).toHaveClass('light');

    await user.click(button);
    expect(button).toHaveAccessibleName('Theme: dark. Switch theme');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement).toHaveClass('dark');

    await user.click(button);
    expect(button).toHaveAccessibleName('Theme: system. Switch theme');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('system');
    expect(document.documentElement).not.toHaveClass('dark');
  });

  it('shares theme state with ThemeToggle', async () => {
    const user = userEvent.setup();
    render(
      <>
        <ThemeToggle />
        <ThemeCycleButton />
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Dark' }));
    expect(screen.getByTestId('theme-cycle')).toHaveAccessibleName('Theme: dark. Switch theme');
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByTestId('theme-cycle'));
    expect(screen.getByTestId('theme-cycle')).toHaveAccessibleName('Theme: system. Switch theme');
    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('applies the stored preference on mount', () => {
    setThemePreference('dark');
    render(<ThemeCycleButton />);
    expect(screen.getByTestId('theme-cycle')).toHaveAccessibleName('Theme: dark. Switch theme');
    expect(document.documentElement).toHaveClass('dark');
  });
});
