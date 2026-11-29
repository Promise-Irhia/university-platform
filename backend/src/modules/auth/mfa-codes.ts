import { createHash, randomInt } from 'crypto';

// No 0/O/1/I so codes are easy to copy by hand.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''));
}
export const normalizeRecovery = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const formatRecovery = (c: string) => `${c.slice(0, 5)}-${c.slice(5)}`;
export const hashRecovery = (c: string) => createHash('sha256').update(normalizeRecovery(c)).digest('hex');
