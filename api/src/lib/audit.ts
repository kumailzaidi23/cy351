import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db';

interface AuditEvent {
  actorId?: number | null;
  targetType?: string;
  targetId?: string | number;
  metadata?: Prisma.InputJsonValue;
}

/** Appends a security-relevant event to audit_logs. Never throws into the request path. */
export async function audit(req: Request, action: string, event: AuditEvent = {}): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: event.actorId ?? req.user?.id ?? null,
        action,
        targetType: event.targetType,
        targetId: event.targetId === undefined ? undefined : String(event.targetId),
        ip: req.ip,
        userAgent: req.get('user-agent')?.slice(0, 255),
        metadata: event.metadata,
      },
    });
  } catch (err) {
    console.error('audit write failed', action, err);
  }
}
