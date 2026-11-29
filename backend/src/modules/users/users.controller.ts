import { Controller, Get, NotFoundException } from '@nestjs/common';
import { AuthUser } from '../../common/auth-user';
import { AllowWithoutMfa, AllowWithoutPasswordChange, CurrentUser } from '../../common/decorators';
import { PrismaService } from '../../database/prisma.service';

@Controller('me')
export class UsersController {
  constructor(private prisma: PrismaService) {}

  @AllowWithoutMfa() @AllowWithoutPasswordChange() @Get()
  async me(@CurrentUser() u: AuthUser) {
    const user = await this.prisma.user.findUnique({
      where: { id: u.userId },
      select: {
        id: true, email: true, role: true, status: true, mfaEnabled: true, mustChangePassword: true, lastLoginAt: true,
        student: { include: { programme: true } },
        lecturer: { include: { department: true } },
      },
    });
    if (!user) throw new NotFoundException();
    let permissions: string[] = [];
    let isSuperAdmin = false;
    if (user.role === 'ADMIN') {
      const asg = await this.prisma.userRoleAssignment.findMany({
        where: { userId: u.userId },
        include: { role: { include: { permissions: { include: { permission: true } } } } },
      });
      permissions = Array.from(new Set(asg.flatMap((a) => a.role.permissions.map((p) => p.permission.key))));
      isSuperAdmin = asg.some((a) => a.role.name === 'SUPER_ADMIN');
    }
    const mfaRequired = (process.env.MFA_REQUIRED ?? 'true') !== 'false' && (user.role === 'ADMIN' || user.role === 'LECTURER');
    return { ...user, permissions, isSuperAdmin, mfaRequired };
  }
}
