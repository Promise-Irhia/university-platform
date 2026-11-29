import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

// Standard time-based one-time passwords (RFC 6238), so Google Authenticator,
// Microsoft Authenticator, Authy and similar apps all work.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of s.toUpperCase().replace(/[\s=]/g, '')) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('Invalid base32 character');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export function hotp(secret: Buffer, counter: number, digits = 6): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', secret).update(msg).digest();
  const off = h[h.length - 1] & 0xf;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}

export const totpStep = (nowMs: number, periodSec = 30) => Math.floor(nowMs / 1000 / periodSec);

/**
 * Returns the time step the code matched, or null. A step at or before lastStep is refused,
 * so a code that was already used cannot be used again. Allows one step either side for clock drift.
 */
export function verifyTotp(secret: Buffer, code: string, nowMs: number, lastStep: number | null, window = 1): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const cur = totpStep(nowMs);
  for (let d = -window; d <= window; d++) {
    const step = cur + d;
    if (lastStep !== null && step <= lastStep) continue;
    if (timingSafeEqual(Buffer.from(hotp(secret, step)), Buffer.from(code))) return step;
  }
  return null;
}

export const newSecret = () => randomBytes(20);

export function otpauthUrl(issuer: string, account: string, secretBase32: string): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
