import { useSyncExternalStore } from 'react';

export type ThemeChoice = 'light' | 'dark' | 'system';

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Current theme choice, shared by every picker on the page. */
export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribe, getThemeChoice);
}

/** Per-tab storage: a new visit starts in light mode, while a reload keeps that tab's choice. */
const STORAGE_KEY = 'sk-theme';
const DEFAULT_CHOICE: ThemeChoice = 'light';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function getThemeChoice(): ThemeChoice {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : DEFAULT_CHOICE;
  } catch {
    return DEFAULT_CHOICE;
  }
}

function apply(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && media().matches);
  document.documentElement.dataset['theme'] = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b0b0c' : '#f7f7f5');
}

export function setThemeChoice(choice: ThemeChoice): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, choice);
  } catch {
    // Storage unavailable: the choice still applies for this page view.
  }
  apply(choice);
  listeners.forEach((l) => l());
}

/** Applies the saved theme and follows OS changes while "system" is selected. */
export function initTheme(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage unavailable: nothing left over to clear.
  }
  apply(getThemeChoice());
  media().addEventListener('change', () => {
    if (getThemeChoice() === 'system') apply('system');
  });
}
