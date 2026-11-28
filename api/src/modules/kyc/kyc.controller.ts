import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db';
import { audit } from '../../lib/audit';
import { badRequest, idParam, notFound } from '../../lib/http';
import { authorize } from '../../lib/authorize';
import { kycUpload, storedPath } from './upload';

export const kycRouter = Router();

const metaSchema = z.object({
  docType: z.enum(['CNIC_FRONT', 'CNIC_BACK', 'SELFIE', 'UTILITY_BILL']),
  cnicNumber: z.string().regex(/^\d{5}-\d{7}-\d$/, 'CNIC must look like 35202-1234567-1'),
  issueDate: z.coerce.date().optional(),
});

kycRouter.post('/kyc/documents', kycUpload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('file is required');
  const meta = metaSchema.parse(req.body);
  const doc = await prisma.kycDocument.create({
    data: {
      userId: req.user!.id,
      docType: meta.docType,
      cnicNumber: meta.cnicNumber,
      issueDate: meta.issueDate,
      originalName: req.file.originalname,
      storedName: req.file.filename,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
    },
  });
  await audit(req, 'KYC_UPLOADED', { targetType: 'kyc_document', targetId: doc.id, metadata: { docType: doc.docType, name: doc.originalName } });
  res.status(201).json({ document: doc, url: `/api/v1/uploads/${encodeURI(doc.storedName)}` });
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
  res.type(doc.mimeType).sendFile(storedPath(doc.storedName));
});
