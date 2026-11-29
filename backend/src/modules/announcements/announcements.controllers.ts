import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import { AdminAnnouncementDto, LecturerAnnouncementDto } from './announcements.dto';
import { AnnouncementsService } from './announcements.service';

@Controller('admin/announcements')
@Roles('ADMIN')
export class AdminAnnouncementsController {
  constructor(private s: AnnouncementsService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.s.adminList(u.institutionId); }
  @Post() @RequirePermissions('announcement.manage') create(@CurrentUser() u: AuthUser, @Body() d: AdminAnnouncementDto, @Req() req: any) { return this.s.adminCreate(u, d, req.ip); }
  @Post(':id/withdraw') @RequirePermissions('announcement.manage') withdraw(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.withdraw(u, id, false, req.ip); }
}

@Controller('lecturer/announcements')
@Roles('LECTURER')
export class LecturerAnnouncementsController {
  constructor(private s: AnnouncementsService) {}
  @Get() feed(@CurrentUser() u: AuthUser) { return this.s.forLecturer(u.userId); }
  @Post() create(@CurrentUser() u: AuthUser, @Body() d: LecturerAnnouncementDto, @Req() req: any) { return this.s.lecturerCreate(u.userId, d, req.ip); }
  @Post(':id/withdraw') withdraw(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.withdraw(u, id, true, req.ip); }
}

@Controller('student/announcements')
@Roles('STUDENT')
export class StudentAnnouncementsController {
  constructor(private s: AnnouncementsService) {}
  @Get() feed(@CurrentUser() u: AuthUser) { return this.s.forStudent(u.userId); }
}
