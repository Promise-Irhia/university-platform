import { formatId, yearKeyFor } from './format-id';
describe('formatId', () => {
  const base = { prefix: 'ABC', separator: '-', sequenceLength: 6 } as const;
  it('formats with 2-digit year', () => {
    expect(formatId({ ...base, yearFormat: 'YY' }, 2026, 529)).toBe('ABC-26-000529');
  });
  it('formats with 4-digit year', () => {
    expect(formatId({ ...base, yearFormat: 'YYYY' }, 2026, 1)).toBe('ABC-2026-000001');
  });
  it('omits the year', () => {
    expect(formatId({ ...base, yearFormat: 'NONE' }, 2026, 7)).toBe('ABC-000007');
  });
  it('does not truncate when the sequence outgrows its padding', () => {
    expect(formatId({ ...base, yearFormat: 'NONE', sequenceLength: 3 }, 2026, 12345)).toBe('ABC-12345');
  });
  it('year key', () => {
    expect(yearKeyFor({ yearFormat: 'NONE' }, 2026)).toBe('');
    expect(yearKeyFor({ yearFormat: 'YY' }, 2026)).toBe('2026');
  });
});
