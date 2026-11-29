import * as SecureStore from 'expo-secure-store';
import { API_URL } from './config';

const ACCESS = 'accessToken';
const REFRESH = 'refreshToken';
let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function saveTokens(access: string, refresh: string) {
  accessToken = access;
  await SecureStore.setItemAsync(ACCESS, access);
  await SecureStore.setItemAsync(REFRESH, refresh);
}
export async function clearTokens() {
  accessToken = null;
  await SecureStore.deleteItemAsync(ACCESS).catch(() => {});
  await SecureStore.deleteItemAsync(REFRESH).catch(() => {});
}
export async function loadTokens(): Promise<boolean> {
  accessToken = await SecureStore.getItemAsync(ACCESS);
  return !!(accessToken || (await SecureStore.getItemAsync(REFRESH)));
}

async function refresh(): Promise<boolean> {
  const token = await SecureStore.getItemAsync(REFRESH);
  if (!token) return false;
  try {
    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: token }),
    });
    if (!res.ok) { await clearTokens(); return false; }
    const d = await res.json();
    await saveTokens(d.accessToken, d.refreshToken);
    return true;
  } catch { return false; }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const send = () => fetch(`${API_URL}${path}`, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  let res: Response;
  try { res = await send(); } catch { throw new ApiError(0, `Cannot reach the server at ${API_URL}. Check Wi-Fi and that the backend is running.`); }
  if (res.status === 401 && opts.auth !== false) {
    if (!refreshing) refreshing = refresh().finally(() => { refreshing = null; });
    if (await refreshing) res = await send();
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  if (!res.ok) {
    const msg = Array.isArray(data?.message) ? data.message.join('\n') : data?.message ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}
