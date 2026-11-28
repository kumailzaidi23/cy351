import type { Request } from 'express';
import { notFound } from './http';

/**
 * Object-level authorisation (fix for V05). Every read of a user-owned object goes through
 * this one function, so the rule is written once. Callers pass the owner ids of the object;
 * listed staff roles are also allowed. Refusals are reported as 404 so the response does not
 * confirm that an id exists.
 */
export function authorize(req: Request, ownerIds: number[], staff: Array<'compliance' | 'admin'> = []): void {
  const u = req.user!;
  if (ownerIds.includes(u.id)) return;
  if ((staff as string[]).includes(u.role)) return;
  throw notFound();
}
