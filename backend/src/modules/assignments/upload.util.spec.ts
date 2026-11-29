import { extOf, signatureMatches, submissionTiming } from './upload.util';

describe('signatureMatches', () => {
  it('accepts a real PDF header and rejects a renamed file', () => {
    expect(signatureMatches('pdf', Buffer.from('%PDF-1.7 ...'))).toBe(true);
    expect(signatureMatches('pdf', Buffer.from('MZ....'))).toBe(false);
  });
  it('accepts zip-based Office files only with a zip header', () => {
    expect(signatureMatches('docx', Buffer.from([0x50, 0x4b, 0x03, 0x04, 1]))).toBe(true);
    expect(signatureMatches('docx', Buffer.from('plain text'))).toBe(false);
  });
  it('rejects binary data labelled as text', () => {
    expect(signatureMatches('txt', Buffer.from('hello'))).toBe(true);
    expect(signatureMatches('txt', Buffer.from([0x68, 0x00, 0x69]))).toBe(false);
  });
});
describe('extOf', () => {
  it('reads the extension in lower case', () => expect(extOf('Report.FINAL.PDF')).toBe('pdf'));
  it('returns empty when there is none', () => expect(extOf('README')).toBe(''));
});
describe('submissionTiming', () => {
  const d = Date.UTC(2026, 10, 20, 12, 0, 0);
  it('accepts on time and rejects after, with a small allowance', () => {
    expect(submissionTiming(d - 1000, d, false, null)).toMatchObject({ ok: true, late: false });
    expect(submissionTiming(d + 5000, d, false, null)).toMatchObject({ ok: true, late: false });
    expect(submissionTiming(d + 11000, d, false, null).ok).toBe(false);
  });
  it('marks work inside the late window as late, and refuses after it', () => {
    expect(submissionTiming(d + 3600000, d, true, d + 7200000)).toMatchObject({ ok: true, late: true });
    expect(submissionTiming(d + 8000000, d, true, d + 7200000).ok).toBe(false);
  });
});
