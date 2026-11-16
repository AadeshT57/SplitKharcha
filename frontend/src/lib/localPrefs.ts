const PINS = 'sk-pinned-groups';
const BUDGETS = 'sk-category-budgets';
const DRAFTS = 'sk-expense-drafts';
const ARCHIVE_DISMISS = 'sk-archive-offer';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: the choice lasts for this page view only.
  }
}

export function pinnedGroupIds(): string[] {
  return read<string[]>(PINS, []);
}

export function togglePinnedGroup(id: string): string[] {
  const current = pinnedGroupIds();
  const next = current.includes(id) ? current.filter((item) => item !== id) : [id, ...current];
  write(PINS, next);
  return next;
}

export type CategoryBudgets = Record<string, number>;

export function categoryBudgets(): CategoryBudgets {
  return read<CategoryBudgets>(BUDGETS, {});
}

export function setCategoryBudget(category: string, paise: number | null) {
  const next = categoryBudgets();
  if (paise === null || paise <= 0) delete next[category];
  else next[category] = paise;
  write(BUDGETS, next);
  return next;
}

export type ExpenseDraft = { description: string; amount: string; expenseDate: string; paidById: string; category: string };

export function readExpenseDraft(groupId: string): ExpenseDraft | null {
  try {
    const raw = sessionStorage.getItem(`${DRAFTS}:${groupId}`);
    return raw ? (JSON.parse(raw) as ExpenseDraft) : null;
  } catch {
    return null;
  }
}

export function writeExpenseDraft(groupId: string, draft: ExpenseDraft) {
  try {
    sessionStorage.setItem(`${DRAFTS}:${groupId}`, JSON.stringify(draft));
  } catch {
    // The form still holds the values until it closes.
  }
}

export function clearExpenseDraft(groupId: string) {
  try {
    sessionStorage.removeItem(`${DRAFTS}:${groupId}`);
  } catch {
    // Nothing stored to remove.
  }
}

export function archiveOfferDismissed(groupId: string): boolean {
  try {
    return sessionStorage.getItem(`${ARCHIVE_DISMISS}:${groupId}`) === '1';
  } catch {
    return false;
  }
}

export function dismissArchiveOffer(groupId: string) {
  try {
    sessionStorage.setItem(`${ARCHIVE_DISMISS}:${groupId}`, '1');
  } catch {
    // The offer can show again on the next visit.
  }
}

/** Stable colour for a group tile, from the name. */
export function groupHue(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${hash % 360} 46% 38%)`;
}
