import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemePreference } from '../../app/theme';
import { cn } from '../../lib/cn';

const OPTIONS: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  return (
    <div
      role="group"
      aria-label="Theme"
      data-testid="theme-toggle"
      className={cn('inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5', className)}
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={theme === value}
          title={`${label} theme`}
          onClick={() => { setTheme(value); }}
          className={cn(
            'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors',
            theme === value ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon size={13} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}

/** Compact single-button cycle toggle (top bar / mobile). */
export function ThemeCycleButton({ className }: { className?: string }) {
  const { theme, isDark, cycleTheme } = useTheme();
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  return (
    <button
      type="button"
      onClick={cycleTheme}
      aria-label={`Theme: ${theme}. Switch theme`}
      title={`Theme: ${theme}${isDark ? ' (dark)' : ' (light)'}`}
      data-testid="theme-cycle"
      className={cn(
        'grid h-9 w-9 place-items-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
        className,
      )}
    >
      <Icon size={15} aria-hidden="true" />
    </button>
  );
}
