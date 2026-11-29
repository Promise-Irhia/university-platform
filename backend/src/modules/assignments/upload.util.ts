import { BadRequestException } from '@nestjs/common';

const MIME: Record<string, string> = {
  pdf: 'application/pdf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
};
export const ALLOWED_LABEL = 'PDF, Word, PowerPoint, Excel, text, PNG or JPG';

const startsWith = (b: Buffer, sig: number[]) => b.length >= sig.length && sig.every((v, i) => b[i] === v);

/** True when the first bytes really look like the type the extension claims. */
export function signatureMatches(ext: string, b: Buffer): boolean {
  switch (ext) {
    case 'pdf': return startsWith(b, [0x25, 0x50, 0x44, 0x46]);
    case 'docx': case 'pptx': case 'xlsx': return startsWith(b, [0x50, 0x4b, 0x03, 0x04]);
    case 'doc': case 'ppt': case 'xls': return startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case 'png': return startsWith(b, [0x89, 0x50, 0x4e, 0x47]);
    case 'jpg': case 'jpeg': return startsWith(b, [0xff, 0xd8, 0xff]);
    case 'txt': return !b.subarray(0, 4096).includes(0x00);
    default: return false;
  }
}

export function extOf(name: string): string {
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(name || '');
  return m ? m[1].toLowerCase() : '';
}

export function validateUpload(file: { originalname: string; buffer: Buffer; size: number } | undefined, maxBytes: number) {
  if (!file || !file.buffer) throw new BadRequestException('Choose a file to upload.');
  if (file.size === 0) throw new BadRequestException('That file is empty.');
  if (file.size > maxBytes) throw new BadRequestException(`That file is too large. The limit is ${Math.round(maxBytes / 1048576)} MB.`);
  const ext = extOf(file.originalname);
  if (!MIME[ext] || !signatureMatches(ext, file.buffer)) throw new BadRequestException(`That file type is not allowed. Allowed: ${ALLOWED_LABEL}.`);
  return { ext, mime: MIME[ext], inline: ['pdf', 'png', 'jpg', 'jpeg'].includes(ext) };
}

/** Deadline check using server time. The allowance protects uploads that were already in flight. */
export function submissionTiming(nowMs: number, deadlineMs: number, allowLate: boolean, lateUntilMs: number | null, allowanceSec = 10) {
  const eff = nowMs - allowanceSec * 1000;
  if (eff <= deadlineMs) return { ok: true, late: false, reason: '' };
  if (allowLate && lateUntilMs && eff <= lateUntilMs) return { ok: true, late: true, reason: '' };
  return { ok: false, late: false, reason: 'The deadline for this assignment has passed.' };
}
