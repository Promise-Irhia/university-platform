import { decryptSecret, encryptSecret } from './crypto-box';
import { formatRecovery, generateRecoveryCodes, hashRecovery, normalizeRecovery } from './mfa-codes';
import { base32Decode, base32Encode, hotp, totpStep, verifyTotp } from './totp';

const RFC_SECRET = Buffer.from('12345678901234567890'); // the secret used in the RFC 6238 examples

describe('TOTP (RFC 6238 test values)', () => {
  it('matches the published codes', () => {
    expect(hotp(RFC_SECRET, totpStep(59 * 1000), 6)).toBe('287082');
    expect(hotp(RFC_SECRET, totpStep(1111111109 * 1000), 6)).toBe('081804');
    expect(hotp(RFC_SECRET, totpStep(2000000000 * 1000), 6)).toBe('279037');
  });
  it('accepts the right code and one step of drift, refuses others', () => {
    const now = 1111111109 * 1000;
    expect(verifyTotp(RFC_SECRET, '081804', now, null)).toBe(totpStep(now));
    expect(verifyTotp(RFC_SECRET, '081804', now + 30000, null)).toBe(totpStep(now)); // one step late
    expect(verifyTotp(RFC_SECRET, '081804', now + 90000, null)).toBeNull();           // too old
    expect(verifyTotp(RFC_SECRET, '000000', now, null)).toBeNull();
    expect(verifyTotp(RFC_SECRET, 'abcdef', now, null)).toBeNull();
  });
  it('refuses a code that was already used', () => {
    const now = 1111111109 * 1000;
    const step = verifyTotp(RFC_SECRET, '081804', now, null)!;
    expect(verifyTotp(RFC_SECRET, '081804', now, step)).toBeNull();
  });
});

describe('base32', () => {
  it('round-trips', () => {
    const b = Buffer.from('hello world 123');
    expect(base32Decode(base32Encode(b)).equals(b)).toBe(true);
  });
  it('matches the RFC encoding of the test secret', () => expect(base32Encode(RFC_SECRET)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'));
});

describe('secret encryption', () => {
  beforeAll(() => { process.env.JWT_ACCESS_SECRET = 'unit-test-secret'; });
  it('round-trips and does not store the plain secret', () => {
    const enc = encryptSecret('JBSWY3DPEHPK3PXP');
    expect(enc).not.toContain('JBSWY3DPEHPK3PXP');
    expect(decryptSecret(enc)).toBe('JBSWY3DPEHPK3PXP');
  });
  it('detects tampering', () => {
    const enc = encryptSecret('JBSWY3DPEHPK3PXP');
    const parts = enc.split('.'); parts[2] = parts[2].slice(0, -2) + 'AA';
    expect(() => decryptSecret(parts.join('.'))).toThrow();
  });
});

describe('recovery codes', () => {
  it('makes 10 distinct 10-character codes', () => {
    const c = generateRecoveryCodes();
    expect(c).toHaveLength(10);
    expect(new Set(c).size).toBe(10);
    c.forEach((x) => expect(x).toMatch(/^[A-HJ-NP-Z2-9]{10}$/));
  });
  it('accepts the code however it was typed', () => {
    expect(hashRecovery('abcde-fghjk')).toBe(hashRecovery('ABCDEFGHJK'));
    expect(normalizeRecovery(' abcde fghjk ')).toBe('ABCDEFGHJK');
    expect(formatRecovery('ABCDEFGHJK')).toBe('ABCDE-FGHJK');
  });
});
