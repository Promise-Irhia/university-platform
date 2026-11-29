import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../modules/audit/audit.service';
import { ALLOW_NO_MFA, ALLOW_NO_PW_CHANGE, IS_PUBLIC } from './decorators';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private jwt: JwtService, private prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers['authorization'];
    if (!header || !header.startsWith('Bearer ')) throw new UnauthorizedException();
    let payload: any;
    try {
      payload = await this.jwt.verifyAsync(header.slice(7), { secret: process.env.JWT_ACCESS_SECRET });
    } catch {
      throw new UnauthorizedException();
    }
    const session = await this.prisma.session.findUnique({ where: { id: payload.sid }, include: { user: true } });
    if (!session || session.revokedAt || session.expiresAt < new Date() || session.user.status !== 'ACTIVE') {
      throw new UnauthorizedException();
    }
    // Administrators and lecturers must finish setting up two-step sign-in before they can do anything else.
    // MFA_REQUIRED=false turns this off (for development only).
    const u = session.user;
    // A temporary password (given by an administrator) must be replaced before anything else.
    if (u.mustChangePassword && !this.reflector.getAllAndOverride<boolean>(ALLOW_NO_PW_CHANGE, [ctx.getHandler(), ctx.getClass()])) {
      throw new ForbiddenException({ message: 'Choose a new password to continue.', code: 'PASSWORD_CHANGE_REQUIRED' });
    }
    if ((process.env.MFA_REQUIRED ?? 'true') !== 'false' && (u.role === 'ADMIN' || u.role === 'LECTURER') && !u.mfaEnabled
        && !this.reflector.getAllAndOverride<boolean>(ALLOW_NO_MFA, [ctx.getHandler(), ctx.getClass()])) {
      throw new ForbiddenException({ message: 'Set up two-step sign-in to continue.', code: 'MFA_SETUP_REQUIRED' });
    }
    req.user = { userId: session.userId, role: session.user.role, institutionId: session.user.institutionId, sessionId: session.id };
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<string[]>('roles', [ctx.getHandler(), ctx.getClass()]);
    if (!roles || roles.length === 0) return true;
    const user = ctx.switchToHttp().getRequest().user;
    if (!user || !roles.includes(user.role)) throw new ForbiddenException();
    return true;
  }
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private reflector: Reflector, private prisma: PrismaService, private audit: AuditService) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<string[]>('permissions', [ctx.getHandler(), ctx.getClass()]);
    if (!required || required.length === 0) return true;
    const user = ctx.switchToHttp().getRequest().user;
    if (!user) throw new ForbiddenException();
    const assignments = await this.prisma.userRoleAssignment.findMany({
      where: { userId: user.userId },
      include: { role: { include: { permissions: { include: { permission: true } } } } },
    });
    const owned = new Set(assignments.flatMap((a) => a.role.permissions.map((p) => p.permission.key)));
    if (!required.every((p) => owned.has(p))) {
      if (user.role === 'ADMIN') {
        const req = ctx.switchToHttp().getRequest();
        await this.audit.log({
          institutionId: user.institutionId, actorUserId: user.userId, action: 'access.denied', entityType: 'Route',
          reason: `${req.method} ${String(req.route?.path ?? req.url).split('?')[0]} needs ${required.join(' + ')}`, outcome: 'DENIED', ipAddress: req.ip,
        });
      }
      throw new ForbiddenException('Missing permission');
    }
    return true;
  }
}
