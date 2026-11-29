import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

// Encrypts the MFA secret before it is stored. Set MFA_ENCRYPTION_KEY (32 random bytes, base64)
// for real use. Without it a key is derived from JWT_ACCESS_SECRET, which is fine for development.
function key(): Buffer {
  const k = process.env.MFA_ENCRYPTION_KEY;
  if (k) {
    const b = Buffer.from(k, 'base64');
    if (b.length !== 32) throw new Error('MFA_ENCRYPTION_KEY must be 32 bytes, base64 encoded');
    return b;
  }
  return createHash('sha256').update(`${process.env.JWT_ACCESS_SECRET}:mfa`).digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), enc.toString('base64url'), c.getAuthTag().toString('base64url')].join('.');
}

export function decryptSecret(token: string): string {
  const [v, iv, enc, tag] = token.split('.');
  if (v !== 'v1' || !iv || !enc || !tag) throw new Error('Unreadable secret');
  const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8');
}
