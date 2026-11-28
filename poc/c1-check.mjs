#!/usr/bin/env node
// C1 result: prints the state of the planted transfer after a compliance officer opened the queue.
//   node poc/c1-check.mjs <transferId>
import { http, token } from './lib.mjs';

const id = Number(process.argv[2]);
const t = (await http('GET', `/transactions/${id}`, { token: await token('admin') })).body.transaction;
const approvals = (await http('GET', '/admin/audit-logs?action=TRANSFER_APPROVED', { token: await token('admin') })).body.logs.filter((l) => l.targetId === String(id));
console.log(JSON.stringify({ transferId: id, status: t?.status, reviewedById: t?.reviewedById ?? null, approvalsInAuditLog: approvals.length }));
