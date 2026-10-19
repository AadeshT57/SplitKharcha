import { type ThemeChoice, setThemeChoice, useThemeChoice } from '../lib/theme';

const OPTIONS: Array<{ id: ThemeChoice; label: string }> = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
];

export function ThemePicker({ compact = false }: { compact?: boolean }) {
  const choice = useThemeChoice();
  return (
    <div role="radiogroup" aria-label="Colour theme" className={compact ? 'segmented segmented--compact' : 'segmented'}>
      {OPTIONS.map((o) => (
        <label key={o.id} className="segmented__option">
          <input
            type="radio"
            name={compact ? 'theme-compact' : 'theme'}
            value={o.id}
            checked={choice === o.id}
            onChange={() => setThemeChoice(o.id)}
            className="sr-only"
          />
          {o.label}
        </label>
      ))}
    </div>
  );
}
