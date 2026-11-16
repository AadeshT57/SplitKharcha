-- Group shape, kitty, guests, promises, bill-level repayments, and open bills.

CREATE TYPE "GroupKind" AS ENUM ('GENERAL', 'TRIP', 'HOME');
CREATE TYPE "ExpenseState" AS ENUM ('POSTED', 'DRAFT');
CREATE TYPE "AdjustmentStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

ALTER TABLE "users" ADD COLUMN "is_placeholder" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "groups" ADD COLUMN "kind" "GroupKind" NOT NULL DEFAULT 'GENERAL';
ALTER TABLE "expenses" ADD COLUMN "paid_from_kitty" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "expenses" ADD COLUMN "state" "ExpenseState" NOT NULL DEFAULT 'POSTED';
ALTER TABLE "settlements" ADD COLUMN "expense_id" TEXT;
ALTER TABLE "invitations" ADD COLUMN "placeholder_user_id" TEXT;

CREATE INDEX "settlements_expense_id_idx" ON "settlements"("expense_id");

ALTER TABLE "settlements" ADD CONSTRAINT "settlements_expense_id_fkey"
    FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "invitations" ADD CONSTRAINT "invitations_placeholder_user_id_fkey"
    FOREIGN KEY ("placeholder_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "kitty_contributions" (
    "id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "contributed_on" DATE NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kitty_contributions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "kitty_contributions_group_id_idx" ON "kitty_contributions"("group_id");

ALTER TABLE "kitty_contributions" ADD CONSTRAINT "kitty_contributions_group_id_fkey"
    FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "kitty_contributions" ADD CONSTRAINT "kitty_contributions_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "payment_promises" (
    "id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "from_user_id" TEXT NOT NULL,
    "to_user_id" TEXT NOT NULL,
    "due_on" DATE NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_promises_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payment_promises_group_id_from_user_id_to_user_id_key" ON "payment_promises"("group_id", "from_user_id", "to_user_id");
CREATE INDEX "payment_promises_from_user_id_due_on_idx" ON "payment_promises"("from_user_id", "due_on");

ALTER TABLE "payment_promises" ADD CONSTRAINT "payment_promises_group_id_fkey"
    FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payment_promises" ADD CONSTRAINT "payment_promises_from_user_id_fkey"
    FOREIGN KEY ("from_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payment_promises" ADD CONSTRAINT "payment_promises_to_user_id_fkey"
    FOREIGN KEY ("to_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payment_promises" ADD CONSTRAINT "payment_promises_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "split_adjustments" (
    "id" TEXT NOT NULL,
    "expense_id" TEXT NOT NULL,
    "requested_by_id" TEXT NOT NULL,
    "status" "AdjustmentStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "split_adjustments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "split_adjustments_expense_id_status_idx" ON "split_adjustments"("expense_id", "status");

ALTER TABLE "split_adjustments" ADD CONSTRAINT "split_adjustments_expense_id_fkey"
    FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "split_adjustments" ADD CONSTRAINT "split_adjustments_requested_by_id_fkey"
    FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
