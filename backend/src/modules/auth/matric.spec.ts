import { letterRuns } from './matric';
describe('letterRuns', () => {
  it('finds the code between separators', () => expect(letterRuns('19/CEG/001')).toEqual(['CEG']));
  it('works without separators', () => expect(letterRuns('19CEG001')).toEqual(['CEG']));
  it('is case-insensitive and returns all runs', () => expect(letterRuns('vuas-ceg-22-001')).toEqual(['VUAS', 'CEG']));
  it('handles empty input', () => { expect(letterRuns('')).toEqual([]); expect(letterRuns(undefined)).toEqual([]); });
});
