import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db';
import { audit } from '../../lib/audit';
import { badRequest, idParam, notFound } from '../../lib/http';
import { authorize } from '../../lib/authorize';
import path from 'node:path';
import { kycUpload, storeKycFile, storedPath } from './upload';

export const kycRouter = Router();

const metaSchema = z.object({
  docType: z.enum(['CNIC_FRONT', 'CNIC_BACK', 'SELFIE', 'UTILITY_BILL']),
  cnicNumber: z.string().regex(/^\d{5}-\d{7}-\d$/, 'CNIC must look like 35202-1234567-1'),
  issueDate: z.coerce.date().optional(),
});

kycRouter.post('/kyc/documents', kycUpload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('file is required');
  const meta = metaSchema.parse(req.body);
  const { storedName, mimeType } = await storeKycFile(req.file.buffer);
  const doc = await prisma.kycDocument.create({
    data: {
      userId: req.user!.id,
      docType: meta.docType,
      cnicNumber: meta.cnicNumber,
      issueDate: meta.issueDate,
      originalName: path.basename(req.file.originalname).slice(0, 120),
      storedName,
      mimeType,
      sizeBytes: req.file.size,
    },
  });
  await audit(req, 'KYC_UPLOADED', { targetType: 'kyc_document', targetId: doc.id, metadata: { docType: doc.docType, name: doc.originalName } });
  res.status(201).json({ document: doc, url: `/api/v1/kyc/documents/${doc.id}/file` });
});

kycRouter.get('/kyc/documents', async (req, res) => {
  const documents = await prisma.kycDocument.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'desc' } });
  res.json({ documents });
});

// Used by the owner's KYC page and by compliance officers reviewing a submission.
kycRouter.get('/kyc/documents/:id/file', async (req, res) => {
  const id = idParam(req);
  // Owner or compliance only (fix for V05); admins do not need identity documents.
  const doc = await prisma.kycDocument.findUnique({ where: { id } });
  if (!doc) throw notFound('Document not found');
  authorize(req, [doc.userId], ['compliance']);
  await audit(req, 'KYC_FILE_VIEWED', { targetType: 'kyc_document', targetId: id });
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Security-Policy', "default-src 'none'; sandbox");
  res.attachment(`kyc-${doc.id}.${doc.storedName.split('.').pop()}`);
  res.type(doc.mimeType).sendFile(storedPath(doc.storedName));
});
