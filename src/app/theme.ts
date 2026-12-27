import { useCallback, useEffect, useSyncExternalStore } from 'react';

export type ThemePreference = 'light' | 'dark' | 'system';

/** Same key + values as app.energent.ai (`energent-ui-theme`). */
export const THEME_STORAGE_KEY = 'energent-ui-theme';

export function parseTheme(value: string | null | undefined): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

export function getStoredTheme(): ThemePreference {
  try {
    return parseTheme(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

export function systemPrefersDark(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false;
  } catch {
    return false;
  }
}

export function resolveIsDark(pref: ThemePreference): boolean {
  return pref === 'dark' || (pref === 'system' && systemPrefersDark());
}

/** Applies `.dark` / `.light` to `<html>` and keeps the theme-color meta in sync. */
export function applyTheme(pref: ThemePreference): boolean {
  if (typeof document === 'undefined') return resolveIsDark(pref);
  const isDark = resolveIsDark(pref);
  const root = document.documentElement;
  root.classList.toggle('dark', isDark);
  root.classList.toggle('light', !isDark);
  root.style.colorScheme = isDark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', isDark ? '#0F172A' : '#F4F7FA');
  return isDark;
}

function storeTheme(pref: ThemePreference): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    /* storage blocked — theme still applies for this session */
  }
}

/* --- Shared external store so every useTheme() consumer stays in sync ------- */

let currentTheme: ThemePreference = getStoredTheme();
const listeners = new Set<() => void>();
let mediaQuery: MediaQueryList | null = null;

function notify(): void {
  for (const listener of listeners) listener();
}

function ensureMediaListener(): void {
  if (mediaQuery !== null || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  try {
    mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaQuery.addEventListener('change', () => {
      applyTheme(currentTheme);
      notify();
    });
  } catch {
    mediaQuery = null;
  }
}

function handleStorage(event: StorageEvent): void {
  if (event.key !== THEME_STORAGE_KEY) return;
  currentTheme = parseTheme(event.newValue);
  applyTheme(currentTheme);
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  ensureMediaListener();
  window.addEventListener('storage', handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', handleStorage);
  };
}

function getSnapshot(): string {
  return `${currentTheme}|${String(resolveIsDark(currentTheme))}`;
}

export function setThemePreference(next: ThemePreference): void {
  currentTheme = next;
  storeTheme(next);
  applyTheme(next);
  notify();
}

export function cycleThemePreference(): void {
  const next: ThemePreference = currentTheme === 'light' ? 'dark' : currentTheme === 'dark' ? 'system' : 'light';
  setThemePreference(next);
}

export interface ThemeState {
  theme: ThemePreference;
  isDark: boolean;
  setTheme: (next: ThemePreference) => void;
  cycleTheme: () => void;
}

export function useTheme(): ThemeState {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => 'system|false');
  const [themePart = 'system', darkPart = 'false'] = snapshot.split('|');
  const theme = parseTheme(themePart);
  const isDark = darkPart === 'true';

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const setTheme = useCallback((next: ThemePreference) => {
    setThemePreference(next);
  }, []);
  const cycleTheme = useCallback(() => {
    cycleThemePreference();
  }, []);

  return { theme, isDark, setTheme, cycleTheme };
}
