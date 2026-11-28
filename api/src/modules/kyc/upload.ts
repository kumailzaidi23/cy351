import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { config } from '../../config';

fs.mkdirSync(config.uploadDir, { recursive: true });

/**
 * Multipart handler for KYC documents.
 *
 * VULN: V15 — insecure file upload:
 *  - the client-supplied Content-Type is trusted and the extension is never checked, so
 *    .html and .svg files are accepted;
 *  - the original filename is kept, and `preservePath` keeps any "../" in it, so a crafted
 *    filename writes outside the upload folder (path traversal) or overwrites another file;
 *  - there is no size limit;
 *  - files are served by express.static from the application origin (see app.ts), so an
 *    uploaded HTML/SVG file runs script in the Finora origin (stored XSS).
 */
export const kycUpload = multer({
  preservePath: true, // "so folder uploads from the mobile app keep their structure"
  storage: multer.diskStorage({
    destination: config.uploadDir,
    filename: (_req, file, cb) => cb(null, file.originalname),
  }),
});

export const storedPath = (storedName: string) => path.join(config.uploadDir, storedName);
