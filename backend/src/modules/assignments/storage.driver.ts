import { Logger } from '@nestjs/common';
import { createReadStream, promises as fs } from 'fs';
import * as path from 'path';
import { Readable } from 'stream';

/** Where uploaded files are kept. Local disk for development, Backblaze B2 for a real server. */
export interface StorageDriver {
  readonly name: string;
  put(key: string, body: Buffer, mime: string): Promise<void>;
  get(key: string): Promise<Readable>;
  read(key: string): Promise<Buffer>;
}

/** Returns what is missing from the Backblaze settings, so a mistake stops the server at startup with a clear message. */
export function b2Missing(env: Record<string, string | undefined>): string[] {
  return ['B2_ENDPOINT', 'B2_REGION', 'B2_BUCKET', 'B2_KEY_ID', 'B2_APP_KEY'].filter((k) => !(env[k] ?? '').trim());
}

class LocalDriver implements StorageDriver {
  readonly name = 'local disk';
  private root() { return path.resolve(process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads')); }
  private resolve(key: string) {
    const root = this.root();
    const p = path.resolve(root, key);
    if (!p.startsWith(root + path.sep)) throw new Error('Path outside the upload folder'); // never leave the upload folder
    return p;
  }
  async put(key: string, body: Buffer) {
    const full = this.resolve(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, body, { flag: 'wx' });
  }
  async get(key: string) { return createReadStream(this.resolve(key)); }
  read(key: string) { return fs.readFile(this.resolve(key)); }
}

class B2Driver implements StorageDriver {
  readonly name: string;
  private client: any;
  private bucket: string;
  private sdk: any;
  constructor(env: Record<string, string | undefined>) {
    // Loaded here, so a computer that only uses local storage does not need the library.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    this.sdk = require('@aws-sdk/client-s3');
    this.bucket = env.B2_BUCKET!.trim();
    this.name = `Backblaze B2 bucket "${this.bucket}"`;
    this.client = new this.sdk.S3Client({
      region: env.B2_REGION!.trim(), endpoint: env.B2_ENDPOINT!.trim().replace(/^(?!https?:\/\/)/, 'https://'),
      credentials: { accessKeyId: env.B2_KEY_ID!.trim(), secretAccessKey: env.B2_APP_KEY!.trim() },
      // Backblaze's S3 interface does not need the extra checksums newer SDK versions add by default.
      requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }
  async put(key: string, body: Buffer, mime: string) {
    await this.client.send(new this.sdk.PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: mime, ContentLength: body.length }));
  }
  async get(key: string) {
    const out = await this.client.send(new this.sdk.GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return out.Body as Readable;
  }
  async read(key: string) {
    const out = await this.client.send(new this.sdk.GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return Buffer.from(await out.Body.transformToByteArray());
  }
}

export function makeStorage(env: Record<string, string | undefined> = process.env): StorageDriver {
  const wanted = (env.STORAGE_DRIVER ?? '').trim().toLowerCase();
  const d: StorageDriver = wanted === 'b2' ? (() => {
    const missing = b2Missing(env);
    if (missing.length) throw new Error(`STORAGE_DRIVER=b2 but these settings are missing: ${missing.join(', ')}`);
    return new B2Driver(env);
  })() : new LocalDriver();
  new Logger('Storage').log(`Uploaded files are kept in: ${d.name}`);
  return d;
}
