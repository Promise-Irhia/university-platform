import { Controller, Get, Query } from '@nestjs/common';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import { AuditService } from './audit.service';

@Controller('admin/audit-logs')
@Roles('ADMIN')
export class AuditController {
  constructor(private audit: AuditService) {}

  @Get()
  @RequirePermissions('audit.read')
  list(@CurrentUser() u: AuthUser, @Query('take') take?: string, @Query('skip') skip?: string, @Query('outcome') outcome?: string) {
    return this.audit.list(u.institutionId, Math.min(Number(take) || 50, 200), Number(skip) || 0, ['DENIED', 'FAILED', 'SUCCESS'].includes(outcome ?? '') ? outcome : undefined);
  }

  @Get('verify')
  @RequirePermissions('audit.read')
  verify(@CurrentUser() u: AuthUser) {
    return this.audit.verifyChain(u.institutionId);
  }
}
