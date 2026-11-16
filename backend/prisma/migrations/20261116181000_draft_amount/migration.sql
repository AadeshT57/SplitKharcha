-- An open bill starts at zero until the table locks it.
ALTER TABLE "expenses" DROP CONSTRAINT "expenses_amount_positive";
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amount_positive" CHECK ("amount_paise" > 0 OR "state" = 'DRAFT');
