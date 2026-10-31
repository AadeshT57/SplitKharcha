import type { ExpenseCategory } from './types';

type CategoryFamily = 'travel' | 'housing' | 'dining' | 'subscriptions' | 'other';

const FAMILY: Record<ExpenseCategory, CategoryFamily> = {
  TRAVEL: 'travel',
  ACCOMMODATION: 'travel',
  RENT: 'housing',
  UTILITIES: 'housing',
  GROCERIES: 'housing',
  FOOD: 'dining',
  ENTERTAINMENT: 'dining',
  SUBSCRIPTIONS: 'subscriptions',
  SHOPPING: 'other',
  HEALTH: 'other',
  OTHER: 'other',
};

function familyOf(category: string): CategoryFamily {
  return FAMILY[category as ExpenseCategory] ?? 'other';
}

/** CSS background (a gradient) for an expense category, as a theme-aware custom property. */
export function categoryColor(category: string): string {
  return `var(--cat-${familyOf(category)})`;
}

/** Faint tint drawn behind a category tag. */
export function categoryShade(category: string): string {
  return `var(--cat-${familyOf(category)}-shade)`;
}
