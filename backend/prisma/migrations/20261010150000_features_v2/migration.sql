-- CreateEnum
CREATE TYPE "RecurrenceFrequency" AS ENUM ('WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "AlertSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- AlterEnum (new values are not used elsewhere in this migration)
ALTER TYPE "SplitType" ADD VALUE 'SHARES';
ALTER TYPE "SplitType" ADD VALUE 'ITEMIZED';

-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "group_id" TEXT;

-- AlterTable
ALTER TABLE "expense_splits" ADD COLUMN     "shares" INTEGER;

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "exchange_rate" DECIMAL(20,8),
ADD COLUMN     "items" JSONB,
ADD COLUMN     "original_amount_minor" INTEGER,
ADD COLUMN     "original_currency" TEXT,
ADD COLUMN     "recurring_expense_id" TEXT,
ADD COLUMN     "tax_tip_paise" INTEGER;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "deleted_at" TIMESTAMP(3),
ADD COLUMN     "email_reminders" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "google_sub" TEXT,
ADD COLUMN     "last_weekly_summary_at" TIMESTAMP(3),
ADD COLUMN     "upi_id" TEXT,
ADD COLUMN     "weekly_summary" BOOLEAN NOT NULL DEFAULT true,
ALTER COLUMN "password_hash" DROP NOT NULL;

-- CreateTable
CREATE TABLE "expense_attachments" (
    "id" TEXT NOT NULL,
    "expense_id" TEXT NOT NULL,
    "uploaded_by_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_comments" (
    "id" TEXT NOT NULL,
    "expense_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recurring_expenses" (
    "id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT,
    "notes" TEXT,
    "amount_paise" INTEGER NOT NULL,
    "paid_by_id" TEXT NOT NULL,
    "split" JSONB NOT NULL,
    "frequency" "RecurrenceFrequency" NOT NULL,
    "anchor_day" INTEGER NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "next_run_on" DATE NOT NULL,
    "paused_at" TIMESTAMP(3),
    "pause_reason" TEXT,
    "last_run_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recurring_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_reminders" (
    "id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "from_user_id" TEXT NOT NULL,
    "to_user_id" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_alerts" (
    "id" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "severity" "AlertSeverity" NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "details" JSONB,
    "occurrences" INTEGER NOT NULL DEFAULT 1,
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledged_at" TIMESTAMP(3),
    "acknowledged_by_id" TEXT,

    CONSTRAINT "security_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "expense_attachments_expense_id_idx" ON "expense_attachments"("expense_id");

-- CreateIndex
CREATE INDEX "expense_comments_expense_id_created_at_idx" ON "expense_comments"("expense_id", "created_at");

-- CreateIndex
CREATE INDEX "recurring_expenses_group_id_idx" ON "recurring_expenses"("group_id");

-- CreateIndex
CREATE INDEX "recurring_expenses_next_run_on_paused_at_idx" ON "recurring_expenses"("next_run_on", "paused_at");

-- CreateIndex
CREATE INDEX "payment_reminders_group_id_from_user_id_to_user_id_created__idx" ON "payment_reminders"("group_id", "from_user_id", "to_user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "security_alerts_dedupe_key_key" ON "security_alerts"("dedupe_key");

-- CreateIndex
CREATE INDEX "security_alerts_acknowledged_at_last_seen_at_idx" ON "security_alerts"("acknowledged_at", "last_seen_at");

-- CreateIndex
CREATE INDEX "audit_logs_group_id_created_at_idx" ON "audit_logs"("group_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_recurring_expense_id_expense_date_key" ON "expenses"("recurring_expense_id", "expense_date");

-- CreateIndex
CREATE UNIQUE INDEX "users_google_sub_key" ON "users"("google_sub");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_recurring_expense_id_fkey" FOREIGN KEY ("recurring_expense_id") REFERENCES "recurring_expenses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_attachments" ADD CONSTRAINT "expense_attachments_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_attachments" ADD CONSTRAINT "expense_attachments_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_comments" ADD CONSTRAINT "expense_comments_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_comments" ADD CONSTRAINT "expense_comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_paid_by_id_fkey" FOREIGN KEY ("paid_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reminders" ADD CONSTRAINT "payment_reminders_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reminders" ADD CONSTRAINT "payment_reminders_from_user_id_fkey" FOREIGN KEY ("from_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_reminders" ADD CONSTRAINT "payment_reminders_to_user_id_fkey" FOREIGN KEY ("to_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_alerts" ADD CONSTRAINT "security_alerts_acknowledged_by_id_fkey" FOREIGN KEY ("acknowledged_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ── Integrity constraints (hand-written) ────────────────────────────────────

ALTER TABLE "groups" ADD CONSTRAINT "groups_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$');

ALTER TABLE "expenses" ADD CONSTRAINT "expenses_foreign_currency_complete" CHECK (
  ("original_currency" IS NULL AND "original_amount_minor" IS NULL AND "exchange_rate" IS NULL)
  OR ("original_currency" ~ '^[A-Z]{3}$' AND "original_amount_minor" > 0 AND "exchange_rate" > 0)
);
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_tax_tip_non_negative" CHECK ("tax_tip_paise" IS NULL OR "tax_tip_paise" >= 0);

ALTER TABLE "expense_splits" ADD CONSTRAINT "expense_splits_shares_positive" CHECK ("shares" IS NULL OR "shares" > 0);

ALTER TABLE "expense_attachments" ADD CONSTRAINT "expense_attachments_size_limit" CHECK ("size_bytes" > 0 AND "size_bytes" <= 5242880);

ALTER TABLE "expense_comments" ADD CONSTRAINT "expense_comments_body_length" CHECK (length(btrim("body")) BETWEEN 1 AND 1000);

ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_amount_positive" CHECK ("amount_paise" > 0);
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_anchor_day_range" CHECK ("anchor_day" BETWEEN 1 AND 31);
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_end_after_start" CHECK ("end_date" IS NULL OR "end_date" >= "start_date");

ALTER TABLE "payment_reminders" ADD CONSTRAINT "payment_reminders_amount_positive" CHECK ("amount_paise" > 0);

-- Backfill the activity feed's group link for existing events.
UPDATE "audit_logs" SET "group_id" = "entity_id" WHERE "entity_type" = 'group' AND "group_id" IS NULL;
UPDATE "audit_logs" SET "group_id" = "metadata"->>'groupId' WHERE "group_id" IS NULL AND "metadata" ? 'groupId';

-- Expense descriptions are private group data and must not sit in admin-visible audit metadata.
UPDATE "audit_logs" SET "metadata" = "metadata" - 'description' WHERE "action" = 'EXPENSE_DELETED' AND "metadata" ? 'description';
