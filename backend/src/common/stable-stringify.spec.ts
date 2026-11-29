import { stableStringify } from './stable-stringify';
describe('stableStringify', () => {
  it('is independent of key order', () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe(stableStringify({ a: { c: 3, d: 2 }, b: 1 }));
  });
  it('treats undefined as null', () => {
    expect(stableStringify(undefined)).toBe('null');
  });
});
