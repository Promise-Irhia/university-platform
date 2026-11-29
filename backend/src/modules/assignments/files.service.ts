import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { createReadStream, promises as fs } from 'fs';
import * as path from 'path';
import { PrismaService } from '../../database/prisma.service';
import { validateUpload } from './upload.util';

export interface UploadedFileLike { originalname: string; buffer: Buffer; size: number }

@Injectable()
export class FilesService {
  constructor(private prisma: PrismaService) {}

  private root() { return path.resolve(process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads')); }
  private maxBytes() { return (Number(process.env.MAX_UPLOAD_MB) || 10) * 1024 * 1024; }
  private resolvePath(key: string) {
    const root = this.root();
    const p = path.resolve(root, key);
    if (!p.startsWith(root + path.sep)) throw new ForbiddenException(); // never leave the upload folder
    return p;
  }

  /** Validates, stores on disk, and records metadata. Not scanned for malware: see README. */
  async save(institutionId: string, uploadedById: string, folder: string, file: UploadedFileLike | undefined) {
    const v = validateUpload(file, this.maxBytes());
    const key = `${institutionId}/${folder}/${randomUUID()}.${v.ext}`;
    const full = this.resolvePath(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, file!.buffer, { flag: 'wx' });
    return this.prisma.storedFile.create({
      data: {
        institutionId, key, originalName: file!.originalname.slice(0, 200), mimeType: v.mime, sizeBytes: file!.size,
        sha256: createHash('sha256').update(file!.buffer).digest('hex'), uploadedById,
      },
    });
  }

  // ───── short-lived signed links, so the phone can open a file without a login header ─────
  private secret() { return `${process.env.JWT_ACCESS_SECRET}:files`; }
  private sign(data: string) { return createHmac('sha256', this.secret()).update(data).digest('base64url'); }

  link(baseUrl: string, file: { id: string }) {
    const body = Buffer.from(JSON.stringify({ f: file.id, e: Math.floor(Date.now() / 1000) + 300 })).toString('base64url');
    return `${baseUrl}/files/${body}.${this.sign(body)}`;
  }

  async resolve(token: string) {
    const [body, sig] = (token || '').split('.');
    const bad = new NotFoundException('This link is not valid or has expired.');
    if (!body || !sig) throw bad;
    const a = Buffer.from(this.sign(body)); const b = Buffer.from(sig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw bad;
    let p: { f: string; e: number };
    try { p = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { throw bad; }
    if (!p.f || p.e < Math.floor(Date.now() / 1000)) throw bad;
    const f = await this.prisma.storedFile.findUnique({ where: { id: p.f } });
    if (!f) throw bad;
    return { ...f, inline: ['application/pdf', 'image/png', 'image/jpeg'].includes(f.mimeType) };
  }

  stream(key: string) { return createReadStream(this.resolvePath(key)); }

  /** The stored bytes, for reading an uploaded spreadsheet or Word file. */
  readBuffer(key: string) { return fs.readFile(this.resolvePath(key)); }
}
