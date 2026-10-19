-- How a repayment was made. Earlier repayments are marked OTHER (unknown).
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'OTHER');

ALTER TABLE "settlements"
    ADD COLUMN "method" "PaymentMethod" NOT NULL DEFAULT 'OTHER',
    ADD COLUMN "confirmation_requested_at" TIMESTAMP(3);
