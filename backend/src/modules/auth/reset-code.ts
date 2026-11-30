import { randomInt } from 'crypto';

// Short enough to type from an email, with no look-alike characters (no 0/O, 1/I/L).
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const RESET_CODE_LENGTH = 8;

export function generateResetCode(): string {
  let s = '';
  for (let i = 0; i < RESET_CODE_LENGTH; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

/** "abcd-2345", " ABCD 2345 " and "ABCD2345" are all the same code. */
export const normaliseResetCode = (s: string) => (s ?? '').toUpperCase().replace(/[\s-]+/g, '');

/** Shown as two groups of four, so it is easy to read out and copy. */
export const formatResetCode = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;
