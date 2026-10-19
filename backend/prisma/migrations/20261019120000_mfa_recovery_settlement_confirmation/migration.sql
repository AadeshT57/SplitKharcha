-- Optional TOTP for every account, single-use recovery codes.
ALTER TABLE "users" ADD COLUMN "mfa_pending_secret_enc" TEXT;

CREATE TABLE "mfa_recovery_codes" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mfa_recovery_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mfa_recovery_codes_user_id_code_hash_key" ON "mfa_recovery_codes"("user_id", "code_hash");

ALTER TABLE "mfa_recovery_codes" ADD CONSTRAINT "mfa_recovery_codes_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Repayments recorded by the payer wait for the recipient to confirm before affecting balances.
-- Existing repayments keep counting: they default to CONFIRMED.
CREATE TYPE "SettlementStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

ALTER TABLE "settlements"
    ADD COLUMN "reference" TEXT,
    ADD COLUMN "status" "SettlementStatus" NOT NULL DEFAULT 'CONFIRMED',
    ADD COLUMN "responded_at" TIMESTAMP(3),
    ADD COLUMN "responded_by_id" TEXT,
    ADD COLUMN "reject_reason" TEXT;

CREATE INDEX "settlements_to_user_id_status_idx" ON "settlements"("to_user_id", "status");

ALTER TABLE "settlements" ADD CONSTRAINT "settlements_responded_by_id_fkey"
    FOREIGN KEY ("responded_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
