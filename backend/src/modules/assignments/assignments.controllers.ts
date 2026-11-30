import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Req, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, Public, Roles } from '../../common/decorators';
import { CreateAssignmentDto, GradeDto, SubmitDto, UpdateAssignmentDto } from './assignments.dto';
import { AssignmentsService } from './assignments.service';
import { FilesService } from './files.service';
import { NotificationsService } from '../notifications/notifications.service';

const base = (req: any) => `${req.protocol}://${req.get('host')}`;
const HARD_CAP = { limits: { fileSize: 25 * 1024 * 1024, files: 1 } }; // the real limit (MAX_UPLOAD_MB) is enforced in FilesService
const upload = { default: { limit: 20, ttl: 60000 } };

@Controller('lecturer/assignments')
@Roles('LECTURER')
export class LecturerAssignmentsController {
  constructor(private s: AssignmentsService, private n: NotificationsService) {}
  @Post() async create(@CurrentUser() u: AuthUser, @Body() d: CreateAssignmentDto, @Req() req: any) { const r = await this.s.create(u.userId, d, req.ip); if (d.publish) await this.n.assignmentPosted(r.id); return r; }
  @Get() list(@CurrentUser() u: AuthUser) { return this.s.listMine(u.userId); }
  @Get(':id') detail(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.lecturerDetail(u.userId, id, base(req)); }
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateAssignmentDto, @Req() req: any) { return this.s.update(u.userId, id, d, req.ip); }
  @Post(':id/publish') async publish(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { const r = await this.s.publish(u.userId, id, req.ip); await this.n.assignmentPosted(id); return r; }
  @Post(':id/archive') archive(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.archive(u.userId, id, req.ip); }
  @Post(':id/release-all') async release(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { const since = new Date(); const r = await this.s.releaseAll(u.userId, id, req.ip); await this.n.marksReleased(id, since); return r; }
  @Post(':id/attachments') @Throttle(upload) @UseInterceptors(FileInterceptor('file', HARD_CAP))
  attach(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: any, @Req() req: any) { return this.s.attach(u.userId, id, file, base(req), req.ip); }
}

@Controller('lecturer/submissions')
@Roles('LECTURER')
export class LecturerSubmissionsController {
  constructor(private s: AssignmentsService, private n: NotificationsService) {}
  @Get(':id') detail(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.submissionDetail(u.userId, id, base(req)); }
  @Patch(':id/grade') async grade(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: GradeDto, @Req() req: any) { const r = await this.s.grade(u.userId, id, d, req.ip); if (d.release) await this.n.gradeReleased(id); return r; }
}

@Controller('student/assignments')
@Roles('STUDENT')
export class StudentAssignmentsController {
  constructor(private s: AssignmentsService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.s.studentList(u.userId); }
  @Get(':id') detail(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.studentDetail(u.userId, id, base(req)); }
  @Post(':id/submit') @Throttle(upload) @UseInterceptors(FileInterceptor('file', HARD_CAP))
  submit(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: SubmitDto, @UploadedFile() file: any, @Req() req: any) { return this.s.submit(u.userId, id, d, file, req.ip); }
}

// Short-lived signed links. No login header needed, so a phone browser can open the file.
@Controller('files')
export class FilesController {
  constructor(private files: FilesService) {}
  @Public() @Get(':token')
  async get(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    const f = await this.files.resolve(token);
    res.set({
      'Content-Type': f.mimeType,
      'Content-Disposition': `${f.inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.originalName)}`,
      'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
    });
    return new StreamableFile(await this.files.stream(f.key));
  }
}
