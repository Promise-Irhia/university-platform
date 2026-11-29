import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, Public, RequirePermissions, Roles } from '../../common/decorators';
import { verifyLink } from '../../common/signed-link';
import { CorrectionDto, CreatePlanDto, DecisionDto, EntryDto, ImportDto, NoteDto, OverrideDto, RespondDto, UpdateEntryDto } from './plans.dto';
import { PlansService } from './plans.service';

const base = (req: any) => `${req.protocol}://${req.get('host')}`;
const MANAGE = 'timetable.manage';
const APPROVE = 'timetable.approve';
const HARD_CAP = { limits: { fileSize: 25 * 1024 * 1024, files: 1 } };
const fmt = (f?: string): 'pdf' | 'xlsx' => { if (f !== 'pdf' && f !== 'xlsx') throw new BadRequestException('Choose pdf or xlsx.'); return f; };

@Controller('admin/timetables')
@Roles('ADMIN')
export class AdminPlansController {
  constructor(private s: PlansService) {}

  @Get() list(@CurrentUser() u: AuthUser, @Query('semesterId', ParseUUIDPipe) semesterId: string) { return this.s.listForSemester(u.institutionId, semesterId); }
  @Post() @RequirePermissions(MANAGE) create(@CurrentUser() u: AuthUser, @Body() d: CreatePlanDto, @Req() req: any) { return this.s.createPlan(u, d, req.ip); }
  @Get('plans/:id') plan(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.planDetail(u.institutionId, id); }
  @Post('plans/:id/revisions') @RequirePermissions(MANAGE) revise(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.newRevision(u, id, req.ip); }

  @Get('versions/:id') version(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.versionDetail(u, id); }
  @Get('versions/:id/download') download(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('format') f: string, @Req() req: any) { return this.s.downloadLink(u, id, fmt(f), base(req)); }

  @Post('versions/:id/entries') @RequirePermissions(MANAGE) addEntry(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: EntryDto, @Req() req: any) { return this.s.addEntry(u, id, d, req.ip); }
  @Patch('entries/:id') @RequirePermissions(MANAGE) editEntry(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateEntryDto, @Req() req: any) { return this.s.updateEntry(u, id, d, req.ip); }
  @Delete('entries/:id') @RequirePermissions(MANAGE) removeEntry(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.deleteEntry(u, id, req.ip); }
  @Post('versions/:id/import-live') @RequirePermissions(MANAGE) importLive(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.importLive(u, id, req.ip); }

  @Post('versions/:id/documents') @RequirePermissions(MANAGE) @Throttle({ default: { limit: 20, ttl: 60000 } }) @UseInterceptors(FileInterceptor('file', HARD_CAP))
  upload(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: any, @Req() req: any) { return this.s.addDocument(u, id, file, req.ip); }
  @Get('documents/:id/link') docLink(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.documentLink(u, id, base(req)); }
  @Post('documents/:id/preview') @RequirePermissions(MANAGE) preview(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.previewImport(u, id); }
  @Post('versions/:id/import') @RequirePermissions(MANAGE) importRows(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: ImportDto, @Req() req: any) { return this.s.commitImport(u, id, d.rows, !!d.replace, req.ip); }

  @Post('versions/:id/send-for-review') @RequirePermissions(MANAGE) sendReview(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.sendForReview(u, id, req.ip); }
  @Post('versions/:id/submit') @RequirePermissions(MANAGE) submit(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: NoteDto, @Req() req: any) { return this.s.submit(u, id, d.note, req.ip); }
  @Post('versions/:id/overrides') override(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: OverrideDto, @Req() req: any) { return this.s.addOverride(u, id, d.conflictKey, d.reason, req.ip); }
  @Post('versions/:id/decision') @RequirePermissions(APPROVE) decide(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: DecisionDto, @Req() req: any) { return this.s.decide(u, id, d.approve, d.note, !!d.publish, req.ip); }
  @Post('versions/:id/publish') @RequirePermissions(APPROVE) publish(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.publish(u, id, req.ip); }
  @Post('corrections/:id/respond') @RequirePermissions(MANAGE) respond(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: RespondDto, @Req() req: any) { return this.s.respond(u, id, d.status, d.response, req.ip); }
}

@Controller('lecturer/timetables')
@Roles('LECTURER')
export class LecturerPlansController {
  constructor(private s: PlansService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.s.lecturerList(u.userId); }
  @Get('versions/:id') version(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.s.lecturerVersion(u.userId, id); }
  @Post('versions/:id/corrections') correct(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: CorrectionDto, @Req() req: any) { return this.s.submitCorrection(u.userId, id, d, req.ip); }
  @Get('versions/:id/download') download(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('format') f: string, @Req() req: any) { return this.s.downloadLink(u, id, fmt(f), base(req)); }
}

@Controller('student/timetables')
@Roles('STUDENT')
export class StudentPlansController {
  constructor(private s: PlansService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.s.studentList(u.userId); }
  @Get('versions/:id/download') download(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('format') f: string, @Req() req: any) { return this.s.downloadLink(u, id, fmt(f), base(req)); }
}

// Opened from the phone's browser. The short-lived signed token is the only credential.
@Controller('timetable-files')
export class PlansDownloadController {
  constructor(private s: PlansService) {}
  @Public() @Get(':token')
  async get(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    const p = verifyLink<{ k: string; v: string; f: 'pdf' | 'xlsx'; s: 'all' | 'me'; u: string; i: string }>(token);
    if (!p || p.k !== 'tt') throw new NotFoundException('This download link is not valid or has expired.');
    const out = await this.s.exportFile(p);
    res.set({
      'Content-Type': out.mime, 'Content-Disposition': `attachment; filename="${out.filename}"`,
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(out.buffer);
  }
}
