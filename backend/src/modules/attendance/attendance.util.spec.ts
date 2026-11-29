import { buildPayload, classify, haversineM, parsePayload, qrWindow, signQr, verifyQr } from './attendance.util';

describe('haversineM', () => {
  it('is zero for the same point', () => expect(haversineM(9.07, 7.4, 9.07, 7.4)).toBeCloseTo(0, 3));
  it('is about 111 m for 0.001 degrees of latitude', () => {
    const d = haversineM(9.07, 7.4, 9.071, 7.4);
    expect(d).toBeGreaterThan(110);
    expect(d).toBeLessThan(112);
  });
});

describe('QR token', () => {
  const id = '3f1c2a52-8b0e-4f0a-9c55-0d0d7d6f1a11';
  it('verifies a correct signature and rejects a wrong secret, window or session', () => {
    const sig = signQr('secret-a', id, 100);
    expect(verifyQr('secret-a', id, 100, sig)).toBe(true);
    expect(verifyQr('secret-b', id, 100, sig)).toBe(false);
    expect(verifyQr('secret-a', id, 101, sig)).toBe(false);
    expect(verifyQr('secret-a', '00000000-0000-4000-8000-000000000000', 100, sig)).toBe(false);
  });
  it('round-trips through the payload format', () => {
    const sig = signQr('s', id, 7);
    expect(parsePayload(buildPayload(id, 7, sig))).toEqual({ sessionId: id, window: 7, sig });
  });
  it('rejects garbage payloads', () => {
    expect(parsePayload('hello')).toBeNull();
    expect(parsePayload('')).toBeNull();
  });
  it('changes window every rotation period', () => {
    expect(qrWindow(0, 20)).toBe(0);
    expect(qrWindow(19999, 20)).toBe(0);
    expect(qrWindow(20000, 20)).toBe(1);
  });
});

describe('classify', () => {
  const start = Date.UTC(2026, 10, 10, 8, 0, 0);
  it('is PRESENT inside the grace period, including the boundary', () => {
    expect(classify(start + 14 * 60000, start, 15)).toBe('PRESENT');
    expect(classify(start + 15 * 60000, start, 15)).toBe('PRESENT');
  });
  it('is LATE after the grace period', () => expect(classify(start + 15 * 60000 + 1, start, 15)).toBe('LATE'));
});
