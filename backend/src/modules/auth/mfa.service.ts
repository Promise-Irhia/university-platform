import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { User } from '@prisma/client';
import * as QRCode from 'qrcode';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { decryptSecret, encryptSecret } from './crypto-box';
import { formatRecovery, generateRecoveryCodes, hashRecovery, normalizeRecovery } from './mfa-codes';
import { base32Decode, base32Encode, newSecret, otpauthUrl, verifyTotp } from './totp';

@Injectable()
export class MfaService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  required() { return (process.env.MFA_REQUIRED ?? 'true') !== 'false'; }
  appliesTo(role: string) { return role === 'ADMIN' || role === 'LECTURER'; }
  private issuer() { return process.env.MFA_ISSUER || 'University Platform'; }

  async status(userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { mfaEnabled: true, role: true } });
    if (!u || !this.appliesTo(u.role)) throw new ForbiddenException('Two-step sign-in is not used for this account.');
    const left = await this.prisma.mfaRecoveryCode.count({ where: { userId, usedAt: null } });
    return { enabled: u.mfaEnabled, recoveryCodesLeft: left };
  }

  /** Creates a new secret (not active until the first code is confirmed). */
  async setup(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !this.appliesTo(user.role)) throw new ForbiddenException('Two-step sign-in is not used for this account.');
    if (user.mfaEnabled) throw new BadRequestException('Two-step sign-in is already on.');
    const b32 = base32Encode(newSecret());
    await this.prisma.user.update({ where: { id: userId }, data: { mfaSecretEnc: encryptSecret(b32), mfaLastStep: null } });
    const url = otpauthUrl(this.issuer(), user.email, b32);
    const qrImage = await QRCode.toDataURL(url, { margin: 1, width: 320, errorCorrectionLevel: 'M' });
    return { secret: (b32.match(/.{1,4}/g) ?? [b32]).join(' '), otpauthUrl: url, qrImage };
  }

  private async newCodes(tx: any, userId: string) {
    const codes = generateRecoveryCodes();
    await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
    await tx.mfaRecoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashRecovery(c) })) });
    return codes.map(formatRecovery);
  }

  async enable(userId: string, code: string, ip?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !this.appliesTo(user.role)) throw new ForbiddenException('Two-step sign-in is not used for this account.');
    if (user.mfaEnabled) throw new BadRequestException('Two-step sign-in is already on.');
    if (!user.mfaSecretEnc) throw new BadRequestException('Start the setup first.');
    const step = verifyTotp(base32Decode(decryptSecret(user.mfaSecretEnc)), code.replace(/\s/g, ''), Date.now(), null);
    if (step === null) throw new BadRequestException('That code is not correct. Check that your phone\'s clock is automatic, then try the next code.');
    const recoveryCodes = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { mfaEnabled: true, mfaLastStep: step, mfaEnrolledAt: new Date() } });
      const codes = await this.newCodes(tx, userId);
      await this.audit.log({ institutionId: user.institutionId, actorUserId: userId, action: 'auth.mfa_enabled', entityType: 'User', entityId: userId, ipAddress: ip }, tx);
      return codes;
    }, { timeout: 20000 });
    return { recoveryCodes };
  }

  /** Checks an authenticator code or a recovery code at sign-in. Each can be used only once. */
  async checkLoginCode(user: User, raw: string): Promise<{ ok: boolean; via?: 'totp' | 'recovery' }> {
    const digits = raw.replace(/\s/g, '');
    if (/^\d{6}$/.test(digits)) {
      if (!user.mfaSecretEnc) return { ok: false };
      const step = verifyTotp(base32Decode(decryptSecret(user.mfaSecretEnc)), digits, Date.now(), user.mfaLastStep ?? null);
      if (step === null) return { ok: false };
      // Claim the step atomically, so the same code cannot be used twice even in parallel.
      const upd = await this.prisma.user.updateMany({ where: { id: user.id, OR: [{ mfaLastStep: null }, { mfaLastStep: { lt: step } }] }, data: { mfaLastStep: step } });
      return upd.count === 1 ? { ok: true, via: 'totp' } : { ok: false };
    }
    const norm = normalizeRecovery(raw);
    if (norm.length === 10) {
      const upd = await this.prisma.mfaRecoveryCode.updateMany({ where: { userId: user.id, codeHash: hashRecovery(norm), usedAt: null }, data: { usedAt: new Date() } });
      return upd.count === 1 ? { ok: true, via: 'recovery' } : { ok: false };
    }
    return { ok: false };
  }

  async regenerate(userId: string, code: string, ip?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.mfaEnabled) throw new BadRequestException('Two-step sign-in is not on.');
    if (!/^\d{6}$/.test(code.replace(/\s/g, ''))) throw new BadRequestException('Enter the 6-digit code from your authenticator app.');
    const r = await this.checkLoginCode(user, code);
    if (!r.ok) throw new BadRequestException('That code is not correct.');
    const recoveryCodes = await this.prisma.$transaction(async (tx) => {
      const codes = await this.newCodes(tx, userId);
      await this.audit.log({ institutionId: user.institutionId, actorUserId: userId, action: 'auth.mfa_recovery_codes_renewed', entityType: 'User', entityId: userId, ipAddress: ip }, tx);
      return codes;
    });
    return { recoveryCodes };
  }
}
