/**
 * Development-only demo data. Refuses to run in production.
 *   npm run db:seed
 */
import { env } from '../config/env.js';
import { encryptSecret } from '../lib/crypto.js';
import { hashPassword } from '../lib/password.js';
import { prisma } from '../lib/prisma.js';
import { generateTotpSecret, otpauthUri } from '../lib/totp.js';
import { dateOf, isoOf } from '../lib/dates.js';
import { type ExpenseBody, resolveExpense } from '../modules/expenses/expense.service.js';
import type { SplitInput } from '../modules/finance/splits.js';
import { runRecurringExpenses } from '../modules/recurring/recurring.service.js';

export const DEMO_PASSWORD = 'SplitKharcha2026';

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Refusing to seed demo data in production.');
  if (await prisma.user.findUnique({ where: { email: 'asha@demo.splitkharcha.com' } })) {
    console.log('Demo data already present. Nothing to do.');
    return;
  }

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const now = new Date();
  // E2E runs pin the secret so they can compute codes; normal seeds get a random one.
  const secret = process.env['SEED_ADMIN_TOTP_SECRET'] || generateTotpSecret();

  await prisma.user.create({
    data: {
      email: 'admin@demo.splitkharcha.com',
      name: 'Platform Admin',
      passwordHash,
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerifiedAt: now,
      mfaSecretEnc: encryptSecret(secret),
      mfaEnabledAt: now,
    },
  });

  const customer = (email: string, name: string) =>
    prisma.user.create({
      data: { email, name, passwordHash, role: 'CUSTOMER', status: 'ACTIVE', emailVerifiedAt: now },
      select: { id: true },
    });

  const asha = await customer('asha@demo.splitkharcha.com', 'Asha Verma');
  const rohan = await customer('rohan@demo.splitkharcha.com', 'Rohan Iyer');
  const meera = await customer('meera@demo.splitkharcha.com', 'Meera Shah');
  const kabir = await customer('kabir@demo.splitkharcha.com', 'Kabir Khan');
  const vikram = await customer('vikram@demo.splitkharcha.com', 'Vikram Rao');

  await prisma.user.update({ where: { id: asha.id }, data: { upiId: 'asha.verma@okdemo' } });
  await prisma.user.update({ where: { id: vikram.id }, data: { upiId: 'vikram@okdemo' } });

  const createGroup = (name: string, description: string, ownerId: string, memberIds: string[], currency = 'INR') =>
    prisma.group.create({
      data: {
        name,
        description,
        currency,
        createdById: ownerId,
        members: { create: [{ userId: ownerId, role: 'OWNER' }, ...memberIds.map((userId) => ({ userId, role: 'MEMBER' as const }))] },
      },
      select: { id: true },
    });

  const goa = await createGroup('Goa Trip', 'Four friends, one long weekend', asha.id, [rohan.id, meera.id, kabir.id]);
  const flat = await createGroup('Flat 4B', 'Shared household costs', vikram.id, []);

  const daysAgo = (n: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - n));
  const everyone = [asha.id, rohan.id, meera.id, kabir.id];

  const addExpense = async (
    groupId: string,
    description: string,
    category: string,
    amountPaise: number | undefined,
    paidById: string,
    expenseDate: Date,
    split: SplitInput,
    options: { currency?: string; foreign?: ExpenseBody['foreign'] } = {},
  ) => {
    const resolved = resolveExpense({ amountPaise, split, foreign: options.foreign }, options.currency ?? 'INR');
    return prisma.expense.create({
      data: {
        groupId,
        description,
        category,
        amountPaise: resolved.amountPaise,
        paidById,
        createdById: paidById,
        expenseDate,
        splitType: split.type,
        originalCurrency: resolved.originalCurrency,
        originalAmountMinor: resolved.originalAmountMinor,
        exchangeRate: resolved.exchangeRate,
        items: resolved.items,
        taxTipPaise: resolved.taxTipPaise,
        splits: { create: resolved.splits },
      },
      select: { id: true },
    });
  };

  await addExpense(goa.id, 'Dinner at Fisherman’s Wharf', 'FOOD', 200000, asha.id, daysAgo(12), { type: 'EQUAL', participantIds: everyone });
  await addExpense(goa.id, 'Airport taxi', 'TRAVEL', 120000, rohan.id, daysAgo(13), { type: 'EQUAL', participantIds: everyone });
  await addExpense(goa.id, 'Groceries for the villa', 'GROCERIES', 80000, meera.id, daysAgo(12), { type: 'EQUAL', participantIds: everyone });
  await addExpense(goa.id, 'Villa booking', 'ACCOMMODATION', 1800000, asha.id, daysAgo(40), {
    type: 'PERCENTAGE',
    shares: [
      { userId: asha.id, basisPoints: 3000 },
      { userId: rohan.id, basisPoints: 2500 },
      { userId: meera.id, basisPoints: 2500 },
      { userId: kabir.id, basisPoints: 2000 },
    ],
  });
  await addExpense(goa.id, 'Scuba diving', 'ENTERTAINMENT', 900000, kabir.id, daysAgo(11), {
    type: 'EXACT',
    shares: [
      { userId: kabir.id, amountPaise: 450000 },
      { userId: rohan.id, amountPaise: 450000 },
    ],
  });
  await prisma.settlement.create({
    data: {
      groupId: goa.id,
      fromUserId: rohan.id,
      toUserId: asha.id,
      amountPaise: 150000,
      settledOn: daysAgo(5),
      createdById: rohan.id,
      method: 'UPI',
      reference: '412398765432',
      status: 'CONFIRMED',
      respondedAt: daysAgo(4),
      respondedById: asha.id,
    },
  });
  await prisma.settlement.create({
    data: {
      groupId: goa.id,
      fromUserId: meera.id,
      toUserId: asha.id,
      amountPaise: 50000,
      settledOn: daysAgo(1),
      createdById: meera.id,
      method: 'CASH',
      note: 'Handed over at the airport',
      status: 'PENDING',
      // Back-dated so the demo can show "Ask to confirm".
      createdAt: daysAgo(1),
    },
  });

  const lunch = await addExpense(goa.id, 'Beach shack lunch', 'FOOD', undefined, meera.id, daysAgo(10), {
    type: 'ITEMIZED',
    items: [
      { name: 'Prawn thali', amountPaise: 65000, participantIds: [meera.id, rohan.id] },
      { name: 'Veg platter', amountPaise: 42000, participantIds: [asha.id] },
      { name: 'Fresh juices', amountPaise: 36000, participantIds: everyone },
    ],
    taxTipPaise: 14300,
  });
  await addExpense(goa.id, 'Kayak rental', 'ENTERTAINMENT', 240000, rohan.id, daysAgo(10), {
    type: 'SHARES',
    shares: [
      { userId: rohan.id, shares: 2 },
      { userId: kabir.id, shares: 2 },
      { userId: asha.id, shares: 1 },
    ],
  });
  await prisma.expenseComment.create({ data: { expenseId: lunch.id, authorId: rohan.id, body: 'Thanks for covering this, Meera!' } });

  await addExpense(flat.id, 'Electricity bill', 'UTILITIES', 345050, vikram.id, daysAgo(70), { type: 'EQUAL', participantIds: [vikram.id] });

  // A USD group with one expense paid in euros, converted at a fixed rate.
  const nyc = await createGroup('NYC Conference', 'Work trip, costs in USD', kabir.id, [meera.id], 'USD');
  await addExpense(nyc.id, 'Hotel (2 nights)', 'ACCOMMODATION', 48000, kabir.id, daysAgo(20), { type: 'EQUAL', participantIds: [kabir.id, meera.id] }, { currency: 'USD' });
  await addExpense(
    nyc.id,
    'Layover dinner in Paris',
    'FOOD',
    undefined,
    meera.id,
    daysAgo(21),
    { type: 'EQUAL', participantIds: [kabir.id, meera.id] },
    { currency: 'USD', foreign: { currency: 'EUR', amountMinor: 8650, rate: '1.08' } },
  );

  // Monthly rent that the job runner keeps generating; seeded with past occurrences.
  const rentStart = isoOf(daysAgo(60));
  const rentSplit: SplitInput = { type: 'EQUAL', participantIds: [asha.id, rohan.id] };
  const rentGroup = await createGroup('Apartment 12', 'Rent and bills', asha.id, [rohan.id]);
  const rent = await prisma.recurringExpense.create({
    data: {
      groupId: rentGroup.id,
      createdById: asha.id,
      description: 'Monthly rent',
      category: 'RENT',
      amountPaise: 3600000,
      paidById: asha.id,
      split: rentSplit,
      frequency: 'MONTHLY',
      anchorDay: dateOf(rentStart).getUTCDate(),
      startDate: dateOf(rentStart),
      nextRunOn: dateOf(rentStart),
    },
    select: { id: true },
  });
  const generated = await runRecurringExpenses({ ruleId: rent.id });

  console.log('\nDemo data created. All demo accounts use the password:', DEMO_PASSWORD);
  console.log('  Customers: asha@, rohan@, meera@, kabir@, vikram@demo.splitkharcha.com');
  console.log(`  Groups   : Goa Trip, Flat 4B, NYC Conference (USD), Apartment 12 (monthly rent, ${generated.expensesCreated} generated)`);
  console.log('  Admin    : admin@demo.splitkharcha.com (MFA required)');
  console.log('  Admin TOTP secret:', secret);
  console.log('  Admin TOTP URI   :', otpauthUri(secret, 'admin@demo.splitkharcha.com'));
  console.log('  Tip: `npm run totp -- <secret>` prints the current code for local testing.\n');
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
