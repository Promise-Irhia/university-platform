import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, Public, RequirePermissions, Roles } from '../../common/decorators';
import { verifyLink } from '../../common/signed-link';
import { GovernanceService } from '../governance/governance.service';
import { AmendDto, DecisionDto, OpenSheetDto, ReviewDto, RulesDto, ScaleDto, ScoresDto } from './results.dto';
import { ResultsService } from './results.service';

const base = (req: any) => `${req.protocol}://${req.get('host')}`;

@Controller('admin')
@Roles('ADMIN')
export class AdminResultsController {
  constructor(private s: ResultsService, private gov: GovernanceService) {}

  @Get('grading') grading(@CurrentUser() u: AuthUser) { return this.s.getGrading(u.institutionId); }
  @Put('grading/scale') @RequirePermissions('grading.manage') scale(@CurrentUser() u: AuthUser, @Body() d: ScaleDto, @Req() req: any) { return this.s.putScale(u, d, req.ip); }
  @Put('grading/rules') @RequirePermissions('grading.manage') rules(@CurrentUser() u: AuthUser, @Body() d: RulesDto, @Req() req: any) { return this.s.putRules(u, d, req.ip); }

  @Get('results') list(@CurrentUser() u: AuthUser, @Query('semesterId', ParseUUIDPipe) semesterId: string) { return this.s.listSheets(u.institutionId, semesterId); }
  @Get('results/sheets/:id') sheet(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.adminSheet(u, id); }
  @Post('results/sheets/:id/review') @RequirePermissions('results.review') review(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: ReviewDto, @Req() req: any) { return this.s.review(u, id, d.approve, d.note, req.ip); }
  @Post('results/sheets/:id/decision') @RequirePermissions('results.approve') decide(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: DecisionDto, @Req() req: any) { return this.s.decide(u, id, d.approve, d.note, !!d.publish, req.ip); }
  @Post('results/sheets/:id/publish') @RequirePermissions('results.approve') publish(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.publish(u, id, req.ip); }

  // Changing a published result needs the Super Admin's approval for everyone else, and the original is kept.
  @Post('results/entries/:id/amend') @RequirePermissions('results.amend')
  amend(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: AmendDto, @Req() req: any) {
    return this.gov.runOrRequest(u, { action: 'RESULT_AMENDMENT', targetType: 'ResultEntry', targetId: id, payload: { entryId: id, data: { ca: d.ca, exam: d.exam, reason: d.reason } }, reason: d.reason }, () => this.s.amend(u, id, d, req.ip), req.ip);
  }

  @Get('results/sheets/:id/export') exportSheet(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.exportLinkForAdmin(u, id, base(req)); }

  @Get('results/students/:id/transcript') @RequirePermissions('student.read') transcript(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.transcriptLinkForAdmin(u, id, base(req)); }
}

@Controller('lecturer/results')
@Roles('LECTURER')
export class LecturerResultsController {
  constructor(private s: ResultsService) {}
  @Get() courses(@CurrentUser() u: AuthUser) { return this.s.lecturerCourses(u.userId); }
  @Post('sheets') open(@CurrentUser() u: AuthUser, @Body() d: OpenSheetDto, @Req() req: any) { return this.s.openSheet(u.userId, d.offeringId, req.ip); }
  @Get('sheets/:id') sheet(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.lecturerSheet(u.userId, id); }
  @Put('sheets/:id/scores') scores(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: ScoresDto, @Req() req: any) { return this.s.saveScores(u.userId, id, d.scores, req.ip); }
  // Scores arrive in a file with many students. Each row is matched to a registered student, and the lecturer reviews it before anything is added.
  @Post('sheets/:id/upload') @Throttle({ default: { limit: 20, ttl: 60000 } }) @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  upload(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: any, @Req() req: any) { return this.s.previewScores(u.userId, id, file, req.ip); }
  @Get('sheets/:id/export') exportSheet(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.exportLinkForLecturer(u.userId, id, base(req)); }
  @Post('sheets/:id/submit') submit(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.submit(u.userId, id, req.ip); }
}

@Controller('student/results')
@Roles('STUDENT')
export class StudentResultsController {
  constructor(private s: ResultsService) {}
  @Get() mine(@CurrentUser() u: AuthUser) { return this.s.studentResults(u.userId); }
  @Get('transcript') transcript(@CurrentUser() u: AuthUser, @Req() req: any) { return this.s.transcriptLinkForStudent(u, base(req)); }
}

// Opened from the phone's browser. The short-lived signed token is the only credential.
@Controller('transcripts')
export class TranscriptDownloadController {
  constructor(private s: ResultsService) {}
  @Public() @Get(':token')
  async get(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    const p = verifyLink<{ k: string; s: string; i: string }>(token);
    if (!p || p.k !== 'tr') throw new NotFoundException('This link is not valid or has expired.');
    const out = await this.s.transcriptFile(p.s, p.i);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${out.filename}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(out.buffer);
  }
}

// Opened from the phone's browser. The short-lived signed token is the only credential.
@Controller('result-files')
export class ResultFilesController {
  constructor(private s: ResultsService) {}
  @Public() @Get(':token')
  async get(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    const p = verifyLink<{ k: string; s: string; i: string }>(token);
    if (!p || p.k !== 'rs') throw new NotFoundException('This link is not valid or has expired.');
    const out = await this.s.exportFile(p.s, p.i);
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${out.filename}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(out.buffer);
  }
}
