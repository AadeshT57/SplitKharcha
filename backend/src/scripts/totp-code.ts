/** Local development helper: prints the current TOTP code for a base32 secret. */
import { currentStep, totpAt } from '../lib/totp.js';

const secret = process.argv[2];
if (!secret) {
  console.error('Usage: npm run totp -- <BASE32_SECRET>');
  process.exit(1);
}
const secondsLeft = 30 - (Math.floor(Date.now() / 1000) % 30);
console.log(`${totpAt(secret, currentStep())}  (valid for ${secondsLeft}s)`);
