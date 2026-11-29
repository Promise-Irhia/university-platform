import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import { PrismaService } from '../../database/prisma.service';
import { AcademicAdminService } from './academic-admin.service';
import {
  CreateAssignmentDto, CreateCourseDto, CreateOfferingDto, CreateOverrideDto, CreatePolicyDto, CreateSemesterDto,
  CreateSessionDto, HistoryDto, SetOpenDto, SetPrerequisitesDto, SetTargetsDto, StudentAcademicDto,
  SubmitRegistrationDto, UpdateCourseDto, UpdatePolicyDto, UpdateSemesterDto,
} from './dto/academic.dto';
import { RegistrationService } from './registration.service';
import { GovernanceService } from '../governance/governance.service';

@Controller('admin')
@Roles('ADMIN')
export class AcademicAdminController {
  constructor(private s: AcademicAdminService, private reg: RegistrationService, private gov: GovernanceService) {}

  @Get('stats') stats(@CurrentUser() u: AuthUser) { return this.s.stats(u.institutionId); }

  // Reference lists can be read by any administrator, so every screen loads. Changing them needs a specific permission.
  @Get('sessions') sessions(@CurrentUser() u: AuthUser) { return this.s.listSessions(u.institutionId); }
  @Post('sessions') @RequirePermissions('calendar.manage') createSession(@CurrentUser() u: AuthUser, @Body() d: CreateSessionDto) { return this.s.createSession(u, d); }

  @Get('semesters') semesters(@CurrentUser() u: AuthUser) { return this.s.listSemesters(u.institutionId); }
  @Post('semesters') @RequirePermissions('calendar.manage') createSemester(@CurrentUser() u: AuthUser, @Body() d: CreateSemesterDto) { return this.s.createSemester(u, d); }
  @Patch('semesters/:id') @RequirePermissions('calendar.manage') updateSemester(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateSemesterDto) { return this.s.updateSemester(u, id, d); }

  @Get('courses') courses(@CurrentUser() u: AuthUser) { return this.s.listCourses(u.institutionId); }
  @Post('courses') @RequirePermissions('course.manage') createCourse(@CurrentUser() u: AuthUser, @Body() d: CreateCourseDto) { return this.s.createCourse(u, d); }
  @Patch('courses/:id') @RequirePermissions('course.manage') updateCourse(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateCourseDto) { return this.s.updateCourse(u, id, d); }
  @Put('courses/:id/prerequisites') @RequirePermissions('course.manage') prereqs(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: SetPrerequisitesDto) { return this.s.setPrerequisites(u, id, d.prerequisiteIds); }

  @Get('offerings') offerings(@CurrentUser() u: AuthUser, @Query('semesterId') semesterId?: string) { return this.s.listOfferings(u.institutionId, semesterId); }
  @Post('offerings') @RequirePermissions('course.manage') createOffering(@CurrentUser() u: AuthUser, @Body() d: CreateOfferingDto) { return this.s.createOffering(u, d); }
  @Put('offerings/:id/targets') @RequirePermissions('course.manage') setTargets(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: SetTargetsDto) { return this.s.setTargets(u, id, d.targets); }
  @Patch('offerings/:id/open') @RequirePermissions('course.manage') setOpen(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: SetOpenDto) { return this.s.setOpen(u, id, d.isOpen); }

  @Get('credit-policies') policies(@CurrentUser() u: AuthUser) { return this.s.listPolicies(u.institutionId); }
  @Post('credit-policies') @RequirePermissions('course.manage') createPolicy(@CurrentUser() u: AuthUser, @Body() d: CreatePolicyDto) { return this.s.createPolicy(u, d); }
  @Patch('credit-policies/:id') @RequirePermissions('course.manage') setPolicy(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdatePolicyDto) { return this.s.setPolicyActive(u, id, d.isActive); }

  @Get('lecturer-assignments') assignments(@CurrentUser() u: AuthUser) { return this.s.listAssignments(u.institutionId); }
  @Post('lecturer-assignments') @RequirePermissions('lecturer.assign') assign(@CurrentUser() u: AuthUser, @Body() d: CreateAssignmentDto) { return this.s.createAssignment(u, d); }
  @Delete('lecturer-assignments/:id') @RequirePermissions('lecturer.assign') unassign(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.endAssignment(u, id); }

  // These three change what a student is allowed to do, so anyone except the Super Admin needs approval first.
  @Patch('students/:id/academic') @RequirePermissions('student.academic')
  studentAcademic(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: StudentAcademicDto, @Req() req: any) {
    const { reason, ...data } = d;
    return this.gov.runOrRequest(u, { action: 'STUDENT_ACADEMIC_UPDATE', targetType: 'Student', targetId: id, payload: { studentId: id, data }, reason }, () => this.s.updateStudentAcademic(u, id, data), req.ip);
  }
  @Post('students/:id/history') @RequirePermissions('student.academic')
  history(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: HistoryDto, @Req() req: any) {
    const { reason, ...data } = d;
    return this.gov.runOrRequest(u, { action: 'STUDENT_HISTORY_ADD', targetType: 'Student', targetId: id, payload: { studentId: id, data }, reason }, () => this.s.addHistory(u, id, data), req.ip);
  }
  @Post('credit-overrides') @RequirePermissions('registration.override')
  override(@CurrentUser() u: AuthUser, @Body() d: CreateOverrideDto, @Req() req: any) {
    return this.gov.runOrRequest(u, { action: 'CREDIT_OVERRIDE', targetType: 'Student', targetId: d.studentId, payload: { dto: d }, reason: d.reason }, () => this.reg.createOverride(u, d, req.ip), req.ip);
  }

  @Get('registration/lookup') @RequirePermissions('registration.read')
  lookup(@CurrentUser() u: AuthUser, @Query('q') q: string) { return this.reg.lookup(u.institutionId, q); }
}

@Controller('student/registration')
@Roles('STUDENT')
export class StudentRegistrationController {
  constructor(private reg: RegistrationService) {}
  @Get('options') options(@CurrentUser() u: AuthUser) { return this.reg.optionsFor(u.userId); }
  @Post('submit') submit(@CurrentUser() u: AuthUser, @Body() d: SubmitRegistrationDto, @Req() req: any) { return this.reg.submit(u.userId, d.offeringIds, req.ip); }
  @Get('history') history(@CurrentUser() u: AuthUser) { return this.reg.historyFor(u.userId); }
}

@Controller('lecturer/courses')
@Roles('LECTURER')
export class LecturerCoursesController {
  constructor(private prisma: PrismaService) {}

  private async lecturerId(userId: string) {
    const l = await this.prisma.lecturer.findUnique({ where: { userId }, select: { id: true } });
    return l?.id;
  }

  @Get()
  async mine(@CurrentUser() u: AuthUser) {
    const lecturerId = await this.lecturerId(u.userId);
    if (!lecturerId) return [];
    const rows = await this.prisma.lecturerCourseAssignment.findMany({
      where: { lecturerId, isActive: true },
      include: { offering: { include: { course: true, semester: { include: { session: true } } } } },
    });
    const counts = await this.prisma.courseRegistration.groupBy({
      by: ['offeringId'], where: { offeringId: { in: rows.map((r) => r.offeringId) }, status: 'REGISTERED' }, _count: { _all: true },
    });
    const byOffering = new Map(counts.map((c) => [c.offeringId, c._count._all]));
    return rows.map((r) => ({
      offeringId: r.offeringId, code: r.offering.course.code, title: r.offering.course.title, credits: r.offering.course.credits,
      semester: r.offering.semester.name, session: r.offering.semester.session.name, isCurrent: r.offering.semester.isCurrent,
      registeredStudents: byOffering.get(r.offeringId) ?? 0,
    }));
  }

  @Get(':offeringId/students')
  async students(@CurrentUser() u: AuthUser, @Param('offeringId', ParseUUIDPipe) offeringId: string) {
    const lecturerId = await this.lecturerId(u.userId);
    const assigned = lecturerId && await this.prisma.lecturerCourseAssignment.findFirst({ where: { lecturerId, offeringId, isActive: true } });
    if (!assigned) return { course: null, students: [] };
    const [offering, regs] = await Promise.all([
      this.prisma.courseOffering.findUnique({ where: { id: offeringId }, include: { course: true } }),
      this.prisma.courseRegistration.findMany({
        where: { offeringId, status: 'REGISTERED' },
        include: { student: { include: { programme: { select: { code: true } } } } },
        orderBy: { student: { lastName: 'asc' } },
      }),
    ]);
    return {
      course: { code: offering.course.code, title: offering.course.title },
      students: regs.map((r) => ({
        studentId: r.studentId, name: `${r.student.lastName} ${r.student.firstName}`, universityId: r.student.universityId,
        matricNumber: r.student.matricNumber, programme: r.student.programme?.code ?? null, level: r.student.currentLevel, isCarryover: r.isCarryover,
      })),
    };
  }
}
