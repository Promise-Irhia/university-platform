import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import { CorrectionDto, CreateAttendanceSessionDto, ExtendDto, ScanDto } from './attendance.dto';
import { AttendanceService } from './attendance.service';

@Controller('lecturer/attendance')
@Roles('LECTURER')
export class LecturerAttendanceController {
  constructor(private s: AttendanceService) {}

  @Post('sessions') create(@CurrentUser() u: AuthUser, @Body() d: CreateAttendanceSessionDto, @Req() req: any) { return this.s.createSession(u.userId, d, req.ip); }
  @Get('sessions') list(@CurrentUser() u: AuthUser) { return this.s.listMine(u.userId); }
  @Get('sessions/:id') detail(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.detail(u.userId, id); }
  @Get('sessions/:id/qr') qr(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.currentQr(u.userId, id); }
  @Post('sessions/:id/extend') extend(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: ExtendDto, @Req() req: any) { return this.s.extend(u.userId, id, d.minutes, req.ip); }
  @Post('sessions/:id/close') close(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.closeSession(u.userId, id, req.ip); }
  @Patch('sessions/:id/students/:studentId') correct(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('studentId', ParseUUIDPipe) studentId: string, @Body() d: CorrectionDto, @Req() req: any) { return this.s.correct(u.userId, id, studentId, d, req.ip); }
  @Get('sessions/:id/export') @Header('Content-Type', 'text/csv; charset=utf-8')
  export(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.exportCsv(u.userId, id); }
}

@Controller('student/attendance')
@Roles('STUDENT')
export class StudentAttendanceController {
  constructor(private s: AttendanceService) {}
  @Post('scan') @Throttle({ default: { limit: 20, ttl: 60000 } })
  scan(@CurrentUser() u: AuthUser, @Body() d: ScanDto) { return this.s.scan(u.userId, d); }
  @Get('history') history(@CurrentUser() u: AuthUser) { return this.s.history(u.userId); }
}

@Controller('admin/attendance')
@Roles('ADMIN')
export class AdminAttendanceController {
  constructor(private s: AttendanceService) {}
  @Get('sessions') @RequirePermissions('attendance.read')
  sessions(@CurrentUser() u: AuthUser) { return this.s.adminSessions(u.institutionId); }
}
