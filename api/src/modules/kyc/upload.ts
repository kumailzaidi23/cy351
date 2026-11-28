import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { config } from '../../config';
import { HttpError } from '../../lib/http';

mkdirSync(config.uploadDir, { recursive: true });

/**
 * KYC upload handling (fix for V15).
 *  - Files are held in memory with a 5 MB cap and a single file per request.
 *  - The type is decided from the first bytes (magic numbers), never from the client's
 *    Content-Type or filename. Only JPEG, PNG and PDF are accepted.
 *  - The stored name is a random UUID plus the extension for the detected type; the original
 *    name is kept only as metadata, so "../" cannot steer the write.
 *  - Files are not served statically; kyc.controller.ts streams them after an ownership check
 *    as an attachment with nosniff.
 */
export const kycUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

const SIGNATURES: Array<{ mime: string; ext: string; bytes: number[] }> = [
  { mime: 'image/jpeg', ext: 'jpg', bytes: [0xff, 0xd8, 0xff] },
  { mime: 'image/png', ext: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: 'application/pdf', ext: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
];

export async function storeKycFile(buf: Buffer): Promise<{ storedName: string; mimeType: string }> {
  const sig = SIGNATURES.find((s) => s.bytes.every((b, i) => buf[i] === b));
  if (!sig) throw new HttpError(415, 'Only JPEG, PNG or PDF files are accepted');
  const storedName = `${randomUUID()}.${sig.ext}`;
  await fs.writeFile(path.join(config.uploadDir, storedName), buf, { flag: 'wx' });
  return { storedName, mimeType: sig.mime };
}

export const storedPath = (storedName: string) => path.join(config.uploadDir, path.basename(storedName));
