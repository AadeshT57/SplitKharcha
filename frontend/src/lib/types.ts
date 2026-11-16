export type AppRole = 'ADMIN' | 'CUSTOMER';
export type AccountStatus = 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
export type GroupRole = 'OWNER' | 'MEMBER';
export type SplitType = 'EQUAL' | 'EXACT' | 'PERCENTAGE' | 'SHARES' | 'ITEMIZED';

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  role: AppRole;
  status: AccountStatus;
  emailVerified: boolean;
  mfaEnabled: boolean;
  createdAt?: string;
  permissions: string[];
};

export type Pagination = { page: number; pageSize: number; total: number; totalPages: number };

export type UserRef = { id: string; name: string };

export type GroupSummary = {
  id: string;
  name: string;
  description: string | null;
  archivedAt: string | null;
  createdAt: string;
  currency: string;
  kind: 'GENERAL' | 'TRIP' | 'HOME';
  myRole: GroupRole;
  memberCount: number;
  expenseCount: number;
  totalSpentPaise: number;
  myBalancePaise: number;
  paymentsWaiting: number;
};

export type GroupMember = { id: string; name: string; email: string | null; isGuest?: boolean; role: GroupRole; joinedAt: string };

export type GroupDetail = {
  id: string;
  name: string;
  description: string | null;
  currency: string;
  kind: 'GENERAL' | 'TRIP' | 'HOME';
  archivedAt: string | null;
  createdAt: string;
  createdBy: UserRef;
  members: GroupMember[];
  myRole: GroupRole;
  totalSpentPaise: number;
  expenseCount: number;
  repaymentsAwaitingMe: number;
};

export type ExpenseSplit = { userId: string; name: string; sharePaise: number; basisPoints: number | null; shares: number | null };

export type ExpenseItem = { name: string; amountPaise: number; participantIds: string[] };

export type Expense = {
  id: string;
  groupId: string;
  description: string;
  category: string | null;
  notes: string | null;
  amountPaise: number;
  currency: string;
  foreign: { currency: string; amountMinor: number; rate: string } | null;
  items: ExpenseItem[] | null;
  taxTipPaise: number | null;
  recurringExpenseId: string | null;
  attachmentCount: number;
  commentCount: number;
  expenseDate: string;
  splitType: SplitType;
  state?: 'POSTED' | 'DRAFT';
  draftParticipantIds?: string[];
  coverage?: Array<{ userId: string; sharePaise: number; paidPaise: number; pendingPaise: number }>;
  adjustments?: Array<{ id: string; status: 'PENDING' | 'ACCEPTED' | 'DECLINED'; createdAt: string; requestedBy: UserRef }>;
  paidBy: UserRef;
  createdBy: UserRef;
  createdAt: string;
  updatedAt: string;
  splits: ExpenseSplit[];
  canEdit: boolean;
};

export type Attachment = { id: string; fileName: string; contentType: string; sizeBytes: number; createdAt: string; uploadedBy: UserRef };

export type ExpenseComment = { id: string; body: string; createdAt: string; author: UserRef; canDelete: boolean };

export type RecurringSeries = {
  id: string;
  description: string;
  category: string | null;
  notes: string | null;
  amountPaise: number;
  split: { type: SplitType };
  frequency: 'WEEKLY' | 'MONTHLY';
  startDate: string;
  endDate: string | null;
  nextRunOn: string;
  active: boolean;
  pauseReason: string | null;
  lastRunAt: string | null;
  paidBy: UserRef;
  createdBy: UserRef;
  generatedCount: number;
  canManage: boolean;
};

export type ActivityEvent = {
  id: string;
  action: string;
  createdAt: string;
  actor: UserRef | null;
  target: UserRef | null;
  expense: { id: string; description: string; amountPaise: number } | null;
  settlement: { id: string; amountPaise: number; fromName: string; toName: string } | null;
  role: string | null;
  self: boolean;
};

export type Preferences = { emailReminders: boolean; weeklySummary: boolean; upiId: string | null; hasPassword: boolean; googleLinked: boolean };

export type SecurityAlert = {
  id: string;
  rule: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  summary: string;
  occurrences: number;
  firstSeenAt: string;
  lastSeenAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: UserRef | null;
};

export type Balance = {
  userId: string;
  name: string;
  netPaise: number;
  /** Repayments awaiting confirmation; not yet part of netPaise. */
  pendingOutPaise: number;
  pendingInPaise: number;
  isMember: boolean;
};
export type SuggestedTransfer = {
  fromUserId: string;
  toUserId: string;
  fromName: string;
  toName: string;
  amountPaise: number;
  pendingPaise: number;
  toUpiId: string | null;
  canRemind: boolean;
};
export type PendingRepaymentTotal = {
  fromUserId: string;
  toUserId: string;
  fromName: string;
  toName: string;
  amountPaise: number;
  count: number;
};
export type BalancesResponse = {
  currency: string;
  balances: Balance[];
  suggestedTransfers: SuggestedTransfer[];
  pendingRepayments: PendingRepaymentTotal[];
};

export type PaymentMethod = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CARD' | 'OTHER';
export type RepaymentWarning =
  | { code: 'DUPLICATE_PENDING'; settlementId: string; createdByName: string }
  | { code: 'OVERPAYMENT'; outstandingPaise: number };

export type Settlement = {
  id: string;
  groupId: string;
  fromUser: UserRef;
  toUser: UserRef;
  amountPaise: number;
  settledOn: string;
  method: PaymentMethod;
  note: string | null;
  reference: string | null;
  status: SettlementStatus;
  respondedAt: string | null;
  respondedBy: UserRef | null;
  rejectReason: string | null;
  createdBy: UserRef;
  createdAt: string;
  canRespond: boolean;
  canAskToConfirm: boolean;
  askToConfirmAfter: string | null;
  canDelete: boolean;
};

export type SettlementStatus = 'PENDING' | 'CONFIRMED' | 'REJECTED';

export type Invitation = { id: string; expiresAt: string; maxUses: number; useCount: number; createdAt: string; invitedBy: UserRef };

export type CustomerDashboard = {
  currency: string;
  totals: { youAreOwedPaise: number; youOwePaise: number; netPaise: number; groupCount: number };
  otherCurrencies: Array<{ currency: string; youAreOwedPaise: number; youOwePaise: number; netPaise: number }>;
  groups: Array<{ id: string; name: string; archived: boolean; currency: string; netPaise: number }>;
  monthlySpending: Array<{ month: string; yourSharePaise: number; youPaidPaise: number }>;
  categoryBreakdown: Array<{ category: string; yourSharePaise: number }>;
  categoryThisMonth: Array<{ category: string; yourSharePaise: number }>;
  youOwe: Array<{
    groupId: string;
    groupName: string;
    currency: string;
    toUserId: string;
    toName: string;
    amountPaise: number;
    toUpiId: string | null;
    openSince: string | null;
    dueOn: string | null;
  }>;
  awaitingYou: Array<{ id: string; groupId: string; groupName: string; currency: string; fromName: string; amountPaise: number }>;
  recentExpenses: Array<{
    id: string;
    groupId: string;
    groupName: string;
    currency: string;
    description: string;
    category: string | null;
    amountPaise: number;
    expenseDate: string;
    paidBy: UserRef;
    yourSharePaise: number;
  }>;
};

export type SessionInfo = {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  current: boolean;
};

export type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: AppRole;
  status: AccountStatus;
  emailVerifiedAt: string | null;
  mfaEnabledAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
};

export type AuditLogEntry = {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
  actor: { id: string; name: string; email?: string } | null;
  target: { id: string; name: string; email?: string } | null;
};

export type PlatformSettings = { registrationEnabled: boolean; announcement: string; invitationExpiryDays: number };

export const EXPENSE_CATEGORIES = [
  'FOOD',
  'GROCERIES',
  'TRAVEL',
  'ACCOMMODATION',
  'RENT',
  'UTILITIES',
  'ENTERTAINMENT',
  'SUBSCRIPTIONS',
  'SHOPPING',
  'HEALTH',
  'OTHER',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
