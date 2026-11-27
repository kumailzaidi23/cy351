export type Role = 'customer' | 'merchant' | 'compliance' | 'admin';

export interface User {
  id: number;
  fullName: string;
  phone: string;
  email: string;
  role: Role;
  status: string;
  kycTier: number;
  dailyLimit: string;
  wallet?: { id: number; currency: string; balance: string };
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

interface ApiInit extends Omit<RequestInit, 'body'> {
  json?: unknown;
}

/**
 * Calls /api/v1 with the session cookies. On 401 it tries the refresh endpoint once and
 * replays the request, so a 15-minute access token does not log the user out.
 */
export async function api<T>(path: string, init: ApiInit = {}, retry = true): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(`/api/v1${path}`, {
    ...rest,
    credentials: 'include',
    headers: json === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
    body: json === undefined ? undefined : JSON.stringify(json),
  });
  if (res.status === 401 && retry && !path.startsWith('/auth/')) {
    const refreshed = await fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include' });
    if (refreshed.ok) return api<T>(path, init, false);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.issues?.map((i: { path: string; message: string }) => `${i.path}: ${i.message}`).join('; ');
    throw new ApiError(res.status, detail || data.error || res.statusText);
  }
  return data as T;
}

export const pkr = (v: string | number) =>
  Number(v).toLocaleString('en-PK', { style: 'currency', currency: 'PKR', minimumFractionDigits: 2 });
