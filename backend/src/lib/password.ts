import argon2 from 'argon2';

// OWASP-recommended Argon2id baseline: 19 MiB memory, 2 iterations, 1 lane.
const options = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

let dummyHashPromise: Promise<string> | undefined;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, options);
}

/** Accounts created with Google have no password; they still pay the hashing cost so timing stays uniform. */
export async function verifyPassword(hash: string | null, password: string): Promise<boolean> {
  if (!hash) return verifyAgainstDummy(password);
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

/** Spend comparable time when the account does not exist, to blunt user enumeration via timing. */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHashPromise ??= argon2.hash('splitkharcha-dummy-password', options);
  await verifyPassword(await dummyHashPromise, password);
  return false;
}
