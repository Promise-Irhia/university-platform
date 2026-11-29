import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthUser } from './auth-user';

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Routes an administrator or lecturer may use before they have set up two-step sign-in. */
export const ALLOW_NO_MFA = 'allowNoMfa';
export const AllowWithoutMfa = () => SetMetadata(ALLOW_NO_MFA, true);
/** Routes usable while a temporary password still has to be replaced. */
export const ALLOW_NO_PW_CHANGE = 'allowNoPwChange';
export const AllowWithoutPasswordChange = () => SetMetadata(ALLOW_NO_PW_CHANGE, true);
export const Roles = (...roles: UserRole[]) => SetMetadata('roles', roles);
export const RequirePermissions = (...perms: string[]) => SetMetadata('permissions', perms);
export const CurrentUser = createParamDecorator(
  (_d: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);
