import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Req, Res } from '@nestjs/common';
import { Response } from 'express';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, Public, RequirePermissions, Roles } from '../../common/decorators';
import { signLink, verifyLink } from '../../common/signed-link';
import { AttendanceReportsService } from './attendance-reports.service';

const base = (req: any) => `${req.protocol}://${req.get('host')}`;
const link = (req: any, institutionId: string, offeringId: string) => ({ url: `${base(req)}/reports/${signLink({ k: 'att', i: institutionId, o: offeringId }, 900)}` });

@Controller('lecturer/attendance/courses')
@Roles('LECTURER')
export class LecturerReportsController {
  constructor(private s: AttendanceReportsService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.s.lecturerCourses(u.userId); }
  @Get(':offeringId/report') async report(@CurrentUser() u: AuthUser, @Param('offeringId', ParseUUIDPipe) o: string) { return this.s.report(await this.s.lecturerMayView(u.userId, o), o); }
  @Get(':offeringId/report-link') async link(@CurrentUser() u: AuthUser, @Param('offeringId', ParseUUIDPipe) o: string, @Req() req: any) { return link(req, await this.s.lecturerMayView(u.userId, o), o); }
}

@Controller('admin/attendance/courses')
@Roles('ADMIN')
export class AdminReportsController {
  constructor(private s: AttendanceReportsService) {}
  @Get() @RequirePermissions('attendance.read') list(@CurrentUser() u: AuthUser) { return this.s.adminCourses(u.institutionId); }
  @Get(':offeringId/report') @RequirePermissions('attendance.read') report(@CurrentUser() u: AuthUser, @Param('offeringId', ParseUUIDPipe) o: string) { return this.s.report(u.institutionId, o); }
  @Get(':offeringId/report-link') @RequirePermissions('attendance.read') link(@CurrentUser() u: AuthUser, @Param('offeringId', ParseUUIDPipe) o: string, @Req() req: any) { return link(req, u.institutionId, o); }
}

@Controller('student/attendance')
@Roles('STUDENT')
export class StudentSummaryController {
  constructor(private s: AttendanceReportsService) {}
  @Get('summary') summary(@CurrentUser() u: AuthUser) { return this.s.studentSummary(u.userId); }
}

// Opened from the phone browser. The signed, short-lived token is the only credential.
@Controller('reports')
export class DownloadController {
  constructor(private s: AttendanceReportsService) {}
  @Public() @Get(':token')
  async download(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    const p = verifyLink<{ k: string; i: string; o: string }>(token);
    if (!p || p.k !== 'att') throw new NotFoundException('This download link is not valid or has expired.');
    const r = await this.s.report(p.i, p.o);
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="attendance-${r.course.code.replace(/[^A-Za-z0-9_-]/g, '')}-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    });
    return this.s.csv(r);
  }
}
