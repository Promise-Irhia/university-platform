import { formatResetCode, generateResetCode, normaliseResetCode, RESET_CODE_LENGTH } from './reset-code';

describe('reset codes', () => {
  it('are the right length and use only clear characters', () => {
    for (let i = 0; i < 500; i++) {
      const c = generateResetCode();
      expect(c).toHaveLength(RESET_CODE_LENGTH);
      expect(c).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]+$/);
    }
  });
  it('are not repeated', () => {
    const seen = new Set(Array.from({ length: 2000 }, generateResetCode));
    expect(seen.size).toBe(2000);
  });
  it('can be typed any reasonable way', () => {
    expect(normaliseResetCode(' abcd-2345 ')).toBe('ABCD2345');
    expect(normaliseResetCode('ABCD 2345')).toBe('ABCD2345');
    expect(normaliseResetCode(formatResetCode('ABCD2345'))).toBe('ABCD2345');
  });
});
