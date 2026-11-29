import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import { CreateRoleDto, DecideDto, SetAdminRolesDto, SetPermissionsDto } from './governance.dto';
import { GovernanceService } from './governance.service';

@Controller('admin')
@Roles('ADMIN')
export class GovernanceController {
  constructor(private g: GovernanceService) {}

  @Get('permissions') @RequirePermissions('admin.manage') permissions() { return this.g.permissionInfo(); }
  @Get('roles') @RequirePermissions('admin.manage') roles(@CurrentUser() u: AuthUser) { return this.g.listRoles(u.institutionId); }
  @Post('roles') @RequirePermissions('admin.manage') create(@CurrentUser() u: AuthUser, @Body() d: CreateRoleDto, @Req() req: any) { return this.g.createRole(u, d.name, d.description, d.permissions, req.ip); }
  @Put('roles/:id/permissions') @RequirePermissions('admin.manage') setPerms(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: SetPermissionsDto, @Req() req: any) { return this.g.setRolePermissions(u, id, d.permissions, req.ip); }
  @Delete('roles/:id') @RequirePermissions('admin.manage') remove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.g.deleteRole(u, id, req.ip); }
  @Put('admins/:id/roles') @RequirePermissions('admin.manage') setRoles(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: SetAdminRolesDto, @Req() req: any) { return this.g.setAdminRoles(u, id, d.roleIds, req.ip); }

  // Any administrator can see their own requests. The Super Admin sees all of them.
  @Get('approvals') approvals(@CurrentUser() u: AuthUser, @Query('status') status?: string) { return this.g.listApprovals(u, ['PENDING', 'APPROVED', 'REJECTED', 'FAILED', 'CANCELLED'].includes(status ?? '') ? status : undefined); }
  @Post('approvals/:id/decide') @RequirePermissions('approval.decide') decide(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: DecideDto, @Req() req: any) { return this.g.decide(u, id, d.approve, d.note, req.ip); }
  @Post('approvals/:id/cancel') cancel(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.g.cancel(u, id, req.ip); }
}
