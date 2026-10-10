export type ThemeChoice = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'sc-theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function getThemeChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  } catch {
    return 'system';
  }
}

function apply(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && media().matches);
  document.documentElement.dataset['theme'] = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f1614' : '#163a33');
}

export function setThemeChoice(choice: ThemeChoice): void {
  try {
    if (choice === 'system') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    // Storage unavailable: the choice still applies for this page view.
  }
  apply(choice);
}

/** Applies the saved theme and follows OS changes while "system" is selected. */
export function initTheme(): void {
  apply(getThemeChoice());
  media().addEventListener('change', () => {
    if (getThemeChoice() === 'system') apply('system');
  });
}
