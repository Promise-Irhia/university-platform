import { createHmac, timingSafeEqual } from 'crypto';

// Defaults only. An institution can override any of these in Institution.settings.attendancePolicy.
export const DEFAULT_POLICY = {
  maxLecturerAccuracyM: 50,
  maxStudentAccuracyM: 100,
  minRadiusM: 20,
  maxRadiusM: 1000,
  maxGraceMinutes: 120,
  maxRegistrationMinutes: 480,
  maxDurationMinutes: 600,
  maxExtensionMinutes: 120,
  processingAllowanceSeconds: 10,
};
export type AttendancePolicy = typeof DEFAULT_POLICY;

const R = 6371000; // metres
export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export const qrWindow = (nowMs: number, rotationSeconds: number) => Math.floor(nowMs / (rotationSeconds * 1000));

export function signQr(secret: string, sessionId: string, window: number): string {
  return createHmac('sha256', secret).update(`${sessionId}:${window}`).digest('base64url').slice(0, 22);
}
export function verifyQr(secret: string, sessionId: string, window: number, sig: string): boolean {
  const a = Buffer.from(signQr(secret, sessionId, window));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}
export const buildPayload = (sessionId: string, window: number, sig: string) => `ATT1.${sessionId}.${window}.${sig}`;
export function parsePayload(p: string): { sessionId: string; window: number; sig: string } | null {
  const m = /^ATT1\.([0-9a-f-]{36})\.(\d{1,12})\.([A-Za-z0-9_-]{10,64})$/i.exec((p ?? '').trim());
  return m ? { sessionId: m[1], window: Number(m[2]), sig: m[3] } : null;
}

/** PRESENT up to and including the grace period, LATE after. */
export function classify(effectiveMs: number, startsAtMs: number, graceMinutes: number): 'PRESENT' | 'LATE' {
  return effectiveMs <= startsAtMs + graceMinutes * 60000 ? 'PRESENT' : 'LATE';
}
