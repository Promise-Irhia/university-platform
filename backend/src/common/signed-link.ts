import { createHmac, timingSafeEqual } from 'crypto';

// Short-lived signed links, so a phone browser can download a report without a login header.
const key = () => `${process.env.JWT_ACCESS_SECRET}:links`;
const sign = (body: string) => createHmac('sha256', key()).update(body).digest('base64url');

export function signLink(payload: Record<string, unknown>, ttlSeconds: number): string {
  const body = Buffer.from(JSON.stringify({ ...payload, e: Math.floor(Date.now() / 1000) + ttlSeconds })).toString('base64url');
  return `${body}.${sign(body)}`;
}

export function verifyLink<T = any>(token: string): (T & { e: number }) | null {
  const [body, sig] = (token || '').split('.');
  if (!body || !sig) return null;
  const a = Buffer.from(sign(body));
  const b = Buffer.from(sig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.e >= Math.floor(Date.now() / 1000) ? p : null;
  } catch { return null; }
}
