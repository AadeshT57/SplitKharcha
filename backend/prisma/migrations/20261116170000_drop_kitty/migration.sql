-- The group kitty is no longer part of the product.
DROP TABLE IF EXISTS "kitty_contributions";
ALTER TABLE "expenses" DROP COLUMN IF EXISTS "paid_from_kitty";
