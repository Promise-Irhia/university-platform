import {
  BadRequestException, ConflictException, ForbiddenException, Injectable,
  InternalServerErrorException, Logger, UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma, User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { IdGenerationService } from '../id-generation/id-generation.service';
import { letterRuns } from './matric';
import { signLink, verifyLink } from '../../common/signed-link';
import { ChangePasswordDto, ForgotPasswordDto, LoginDto, MfaLoginDto, RegisterDto, ResetPasswordDto } from './dto/auth.dto';
import { MfaService } from './mfa.service';
import { passwordProblem } from './password-policy';
import { MailService } from '../mail/mail.service';
import { resetEmailContent } from '../mail/mail.templates';
import { formatResetCode, generateResetCode, normaliseResetCode } from './reset-code';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const REFRESH_DAYS = 30;
// A valid bcrypt hash used only to keep login timing similar when the email is unknown.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

interface Meta { ip?: string; userAgent?: string }

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  constructor(
    private prisma: PrismaService, private jwt: JwtService,
    private ids: IdGenerationService, private audit: AuditService, private mfa: MfaService, private mail: MailService,
  ) {}

  private async institutionId(): Promise<string> {
    const inst = await this.prisma.institution.findUnique({ where: { code: process.env.INSTITUTION_CODE } });
    if (!inst) throw new InternalServerErrorException('Institution not configured. Run: npm run setup');
    return inst.id;
  }

  /** Finds the programme whose matric code appears as a run of letters in the matric number (19/CEG/001 -> CEG). */
  async detectProgramme(institutionId: string, matric?: string) {
    const runs = letterRuns(matric);
    if (runs.length === 0) return { programme: null, ambiguous: false };
    const found = await this.prisma.programme.findMany({ where: { institutionId, isActive: true, matricCode: { in: runs } } });
    if (found.length === 1) return { programme: found[0], ambiguous: false };
    return { programme: null, ambiguous: found.length > 1 };
  }

  async programmesPublic() {
    const institutionId = await this.institutionId();
    const rows = await this.prisma.programme.findMany({
      where: { institutionId, isActive: true }, orderBy: { name: 'asc' },
      include: { department: { include: { faculty: true } } },
    });
    return rows.map((p) => ({ id: p.id, name: p.name, code: p.code, department: p.department.name, faculty: p.department.faculty.name }));
  }

  async detectPublic(matric?: string) {
    const institutionId = await this.institutionId();
    const d = await this.detectProgramme(institutionId, matric);
    return d.programme ? { programmeId: d.programme.id, name: d.programme.name } : { programmeId: null, ambiguous: d.ambiguous };
  }

  async register(dto: RegisterDto, meta: Meta) {
    const institutionId = await this.institutionId();
    const existing = await this.prisma.user.findUnique({ where: { institutionId_email: { institutionId, email: dto.email } } });
    if (existing) throw new ConflictException('An account with this email already exists');

    const matric = dto.matricNumber?.trim().toUpperCase() || undefined;
    const detected = await this.detectProgramme(institutionId, matric);
    let programme = detected.programme;
    if (programme) {
      if (dto.programmeId && dto.programmeId !== programme.id) {
        throw new BadRequestException(`Your matriculation number belongs to ${programme.name}. Choose that programme or check your matriculation number.`);
      }
    } else {
      if (!dto.programmeId) throw new BadRequestException('Please choose your course of study.');
      programme = await this.prisma.programme.findFirst({ where: { id: dto.programmeId, institutionId, isActive: true } });
      if (!programme) throw new BadRequestException('Unknown course of study.');
    }

    const weak = passwordProblem(dto.password, dto.email);
    if (weak) throw new BadRequestException(weak);
    const passwordHash = await bcrypt.hash(dto.password, 12);
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Development behaviour: accounts are ACTIVE immediately (no email verification yet).
        const user = await tx.user.create({
          data: { institutionId, email: dto.email, passwordHash, role: 'STUDENT', status: 'ACTIVE' },
        });
        const universityId = await this.ids.generate('STUDENT', institutionId, tx);
        const student = await tx.student.create({
          data: {
            institutionId, userId: user.id, universityId, matricNumber: matric,
            firstName: dto.firstName, lastName: dto.lastName,
            programmeId: programme.id, currentLevel: programme.entryLevel,
          },
        });
        await this.audit.log({
          institutionId, actorUserId: user.id, action: 'auth.register', entityType: 'Student', entityId: student.id,
          after: { universityId, email: dto.email, programmeId: programme.id, programmeAutoDetected: !!detected.programme }, ipAddress: meta.ip,
        }, tx);
        return { userId: user.id, universityId, programme: programme.name, message: 'Registered. You can now log in.' };
      }, { timeout: 15000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('Email or matriculation number already in use');
      }
      throw e;
    }
  }

  async login(dto: LoginDto, meta: Meta) {
    const institutionId = await this.institutionId();
    const user = await this.prisma.user.findUnique({ where: { institutionId_email: { institutionId, email: dto.email } } });
    const invalid = new UnauthorizedException('Invalid email or password');
    if (!user) { await bcrypt.compare(dto.password, DUMMY_HASH); throw invalid; }
    if (user.lockedUntil && user.lockedUntil > new Date()) throw new ForbiddenException('Account temporarily locked. Try again later.');

    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) {
      const failed = user.failedLogins + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: failed >= MAX_FAILED
          ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60000) }
          : { failedLogins: failed },
      });
      await this.audit.log({ institutionId, actorUserId: user.id, action: 'auth.login_failed', entityType: 'User', entityId: user.id, ipAddress: meta.ip });
      throw invalid;
    }
    if (user.status !== 'ACTIVE') throw new ForbiddenException('Account is not active');

    // Two-step sign-in: the password alone does not open a session. The failure counter is not reset here,
    // so guessing the code is limited just like guessing the password.
    if (this.mfa.appliesTo(user.role) && user.mfaEnabled) {
      return { mfaRequired: true as const, mfaToken: signLink({ k: 'mfa', u: user.id }, 300) };
    }

    await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
    await this.audit.log({ institutionId, actorUserId: user.id, action: 'auth.login', entityType: 'User', entityId: user.id, ipAddress: meta.ip });
    return this.issueNewSession(user, { ...meta, deviceLabel: dto.deviceLabel });
  }

  async verifyMfaLogin(dto: MfaLoginDto, meta: Meta) {
    const p = verifyLink<{ k: string; u: string }>(dto.mfaToken);
    if (!p || p.k !== 'mfa') throw new UnauthorizedException('Your sign-in timed out. Please start again.');
    const user = await this.prisma.user.findUnique({ where: { id: p.u } });
    if (!user || user.status !== 'ACTIVE' || !user.mfaEnabled) throw new UnauthorizedException();
    if (user.lockedUntil && user.lockedUntil > new Date()) throw new ForbiddenException('Account temporarily locked. Try again later.');
    const r = await this.mfa.checkLoginCode(user, dto.code);
    if (!r.ok) {
      const failed = user.failedLogins + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: failed >= MAX_FAILED ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60000) } : { failedLogins: failed },
      });
      await this.audit.log({ institutionId: user.institutionId, actorUserId: user.id, action: 'auth.mfa_failed', entityType: 'User', entityId: user.id, outcome: 'FAILED', ipAddress: meta.ip });
      throw new UnauthorizedException('That code is not correct.');
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
    await this.audit.log({
      institutionId: user.institutionId, actorUserId: user.id, action: 'auth.login', entityType: 'User', entityId: user.id,
      reason: r.via === 'recovery' ? 'Signed in with a recovery code' : undefined, ipAddress: meta.ip,
    });
    return this.issueNewSession(user, { ...meta, deviceLabel: dto.deviceLabel });
  }

  private async issueNewSession(user: User, meta: Meta & { deviceLabel?: string }) {
    const secret = randomBytes(32).toString('hex');
    const session = await this.prisma.session.create({
      data: {
        userId: user.id, refreshTokenHash: sha(secret), deviceLabel: meta.deviceLabel,
        ipAddress: meta.ip, userAgent: meta.userAgent,
        expiresAt: new Date(Date.now() + REFRESH_DAYS * 86400000),
      },
    });
    return this.tokens(user, session.id, secret);
  }

  private async tokens(user: User, sessionId: string, secret: string) {
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, role: user.role, sid: sessionId },
      { secret: process.env.JWT_ACCESS_SECRET, expiresIn: '15m' },
    );
    return { accessToken, refreshToken: `${sessionId}.${secret}`, expiresInSeconds: 900, role: user.role };
  }

  async refresh(refreshToken: string) {
    const [sessionId, secret] = refreshToken.split('.');
    const uuid = /^[0-9a-f-]{36}$/i;
    const session = sessionId && secret && uuid.test(sessionId)
      ? await this.prisma.session.findUnique({ where: { id: sessionId }, include: { user: true } })
      : null;
    if (!session || session.revokedAt || session.expiresAt < new Date() || session.user.status !== 'ACTIVE') throw new UnauthorizedException();
    const a = Buffer.from(sha(secret)); const b = Buffer.from(session.refreshTokenHash);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      // Old/reused token: assume theft, kill the session.
      await this.prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
      throw new UnauthorizedException();
    }
    const newSecret = randomBytes(32).toString('hex');
    await this.prisma.session.update({ where: { id: session.id }, data: { refreshTokenHash: sha(newSecret) } });
    return this.tokens(session.user, session.id, newSecret);
  }

  async logout(sessionId: string) {
    await this.prisma.session.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
    return { message: 'Logged out' };
  }

  /** For a signed-in person, whether replacing a temporary password or just choosing a new one. */
  async changePassword(userId: string, sessionId: string, dto: ChangePasswordDto, ip?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    if (user.lockedUntil && user.lockedUntil > new Date()) throw new ForbiddenException('Account temporarily locked. Try again later.');
    if (!(await bcrypt.compare(dto.currentPassword, user.passwordHash))) {
      const failed = user.failedLogins + 1; // a stolen session must not be able to guess the current password freely
      await this.prisma.user.update({ where: { id: user.id }, data: failed >= MAX_FAILED ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60000) } : { failedLogins: failed } });
      await this.audit.log({ institutionId: user.institutionId, actorUserId: user.id, action: 'auth.password_change_failed', entityType: 'User', entityId: user.id, outcome: 'FAILED', ipAddress: ip });
      throw new UnauthorizedException('Your current password is not correct.');
    }
    const weak = passwordProblem(dto.newPassword, user.email, dto.currentPassword);
    if (weak) throw new BadRequestException(weak);
    const passwordHash = await bcrypt.hash(dto.newPassword, 12);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false, passwordChangedAt: new Date(), failedLogins: 0, lockedUntil: null } });
      // Every other device is signed out. This one stays.
      await tx.session.updateMany({ where: { userId: user.id, revokedAt: null, NOT: { id: sessionId } }, data: { revokedAt: new Date() } });
      await this.audit.log({ institutionId: user.institutionId, actorUserId: user.id, action: 'auth.password_changed', entityType: 'User', entityId: user.id, reason: user.mustChangePassword ? 'Replaced a temporary password' : undefined, ipAddress: ip }, tx);
    }, { timeout: 20000 });
    return { message: 'Password changed. Your other devices were signed out.' };
  }

  /** Sends a short code by email. The answer is always the same, so nobody can use it to find out who has an account. */
  async forgotPassword(dto: ForgotPasswordDto) {
    const generic = { message: 'If that account exists, an email with a reset code has been sent. It works for 30 minutes.' };
    const institutionId = await this.institutionId();
    const user = await this.prisma.user.findUnique({ where: { institutionId_email: { institutionId, email: dto.email } } });
    if (!user || user.status !== 'ACTIVE') return generic;
    // At most 3 codes an hour per account, so nobody can flood a person's inbox.
    const recent = await this.prisma.passwordResetToken.count({ where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 3600000) } } });
    if (recent >= 3) return generic;
    const code = generateResetCode();
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }), // an older code stops working
      this.prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: sha(code), expiresAt: new Date(Date.now() + 30 * 60000) } }),
    ]);
    const inst = await this.prisma.institution.findUnique({ where: { id: institutionId }, select: { name: true } });
    const sent = await this.mail.send({ to: user.email, ...resetEmailContent(formatResetCode(code), inst?.name ?? 'the university', 30) });
    // On your own PC only, when email is not set up, the code is shown in the server window so you can still test. Never on a live server.
    if (!sent && process.env.NODE_ENV !== 'production') this.logger.warn(`[DEV] Email is not set up. Reset code for ${user.email}: ${formatResetCode(code)}`);
    await this.audit.log({ institutionId, actorUserId: user.id, action: 'auth.password_reset_requested', entityType: 'User', entityId: user.id, outcome: sent ? 'SUCCESS' : 'FAILED' });
    return generic;
  }

  async resetPassword(dto: ResetPasswordDto) {
    const bad = new BadRequestException('That code is not valid, or it has expired. Ask for a new one.');
    const institutionId = await this.institutionId();
    const user = await this.prisma.user.findUnique({ where: { institutionId_email: { institutionId, email: dto.email } } });
    if (!user || user.status !== 'ACTIVE') throw bad;
    const active = await this.prisma.passwordResetToken.findFirst({ where: { userId: user.id, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
    if (!active) throw bad;
    const given = Buffer.from(sha(normaliseResetCode(dto.code))), want = Buffer.from(active.tokenHash);
    if (given.length !== want.length || !timingSafeEqual(given, want)) {
      // Five wrong tries and the code is dead, so it cannot be guessed.
      const attempts = active.attempts + 1;
      await this.prisma.passwordResetToken.update({ where: { id: active.id }, data: attempts >= 5 ? { attempts, usedAt: new Date() } : { attempts } });
      throw bad;
    }
    const weak = passwordProblem(dto.newPassword, user.email);
    if (weak) throw new BadRequestException(weak);
    const passwordHash = await bcrypt.hash(dto.newPassword, 12);
    await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({ where: { id: user.id }, data: { passwordHash, failedLogins: 0, lockedUntil: null, mustChangePassword: false, passwordChangedAt: new Date() } });
      await tx.passwordResetToken.update({ where: { id: active.id }, data: { usedAt: new Date() } });
      await tx.session.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log({ institutionId: u.institutionId, actorUserId: u.id, action: 'auth.password_reset', entityType: 'User', entityId: u.id }, tx);
    }, { timeout: 15000 });
    return { message: 'Password updated. Please sign in.' };
  }
}
