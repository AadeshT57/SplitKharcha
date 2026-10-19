/**
 * One-time, operator-run command that provisions an administrator with mandatory TOTP MFA.
 *
 *   BOOTSTRAP_ADMIN_PASSWORD='...' npm run bootstrap:admin -- --email admin@example.com --name "Ops Admin"
 *
 * Refuses to run if an administrator already exists unless --additional is passed.
 */
import { parseArgs } from 'node:util';
import { emailSchema, nameSchema, passwordSchema } from '../common/validation.js';
import { encryptSecret } from '../lib/crypto.js';
import { hashPassword } from '../lib/password.js';
import { prisma } from '../lib/prisma.js';
import { generateTotpSecret, otpauthUri } from '../lib/totp.js';
import { AuditActions, audit } from '../modules/audit/audit.service.js';
import { issueRecoveryCodes } from '../modules/auth/mfa.service.js';

async function main() {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      additional: { type: 'boolean', default: false },
    },
  });

  const email = emailSchema.parse(values.email);
  const name = nameSchema.parse(values.name ?? 'Administrator');
  const password = passwordSchema.parse(process.env['BOOTSTRAP_ADMIN_PASSWORD']);

  const existingAdmins = await prisma.user.count({ where: { role: 'ADMIN' } });
  if (existingAdmins > 0 && !values.additional) {
    throw new Error('An administrator already exists. Pass --additional to create another one deliberately.');
  }
  if (await prisma.user.findUnique({ where: { email } })) {
    throw new Error('An account with this email already exists. Choose a dedicated admin email.');
  }

  const secret = generateTotpSecret();
  const admin = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        email,
        name,
        passwordHash: await hashPassword(password),
        role: 'ADMIN',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        mfaSecretEnc: encryptSecret(secret),
        mfaEnabledAt: new Date(),
      },
      select: { id: true, email: true },
    });
    await audit({ action: AuditActions.ADMIN_BOOTSTRAPPED, actorId: null, targetId: created.id, metadata: { via: 'cli' } }, tx);
    return { ...created, recoveryCodes: await issueRecoveryCodes(tx, created.id) };
  });

  console.log('\nAdministrator created:', admin.email);
  console.log('\nAdd this account to your authenticator app NOW. It will not be shown again.');
  console.log('  Secret :', secret);
  console.log('  URI    :', otpauthUri(secret, admin.email));
  console.log('\nRecovery codes (each works once if the authenticator is lost). Store them offline:');
  for (const code of admin.recoveryCodes) console.log('  ', code);
  console.log('\nThe 6-digit code is required at every admin login.\n');
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
