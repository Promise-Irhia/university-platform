import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import { CreateAdminDto } from './admin-extras.dto';
import { AdminExtrasService } from './admin-extras.service';

@Controller('admin')
@Roles('ADMIN')
export class AdminExtrasController {
  constructor(private s: AdminExtrasService) {}
  @Get('admins') @RequirePermissions('admin.manage') admins(@CurrentUser() u: AuthUser) { return this.s.listAdmins(u.institutionId); }
  @Post('admins') @RequirePermissions('admin.manage') create(@CurrentUser() u: AuthUser, @Body() d: CreateAdminDto, @Req() req: any) { return this.s.createAdmin(u, d.email, d.roleIds, req.ip); }
  @Post('users/:id/reset-password') @RequirePermissions('user.suspend') reset(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.resetPassword(u, id, req.ip); }
  @Post('users/:id/reset-mfa') @RequirePermissions('user.suspend') resetMfa(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.resetMfa(u, id, req.ip); }
  @Get('students/:id') @RequirePermissions('student.read') student(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.student(u.institutionId, id); }
}
