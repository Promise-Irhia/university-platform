import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, Roles } from '../../common/decorators';
import { CreateMaterialDto, UpdateMaterialDto } from './materials.dto';
import { MaterialsService } from './materials.service';

const base = (req: any) => `${req.protocol}://${req.get('host')}`;
const HARD_CAP = { limits: { fileSize: 25 * 1024 * 1024, files: 1 } };

@Controller('lecturer/materials')
@Roles('LECTURER')
export class LecturerMaterialsController {
  constructor(private s: MaterialsService) {}
  @Post() @Throttle({ default: { limit: 20, ttl: 60000 } }) @UseInterceptors(FileInterceptor('file', HARD_CAP))
  create(@CurrentUser() u: AuthUser, @Body() d: CreateMaterialDto, @UploadedFile() file: any, @Req() req: any) { return this.s.create(u.userId, d, file, base(req), req.ip); }
  @Get() list(@CurrentUser() u: AuthUser, @Query('offeringId', ParseUUIDPipe) offeringId: string, @Req() req: any) { return this.s.listMine(u.userId, offeringId, base(req)); }
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateMaterialDto, @Req() req: any) { return this.s.update(u.userId, id, d, req.ip); }
  @Post(':id/archive') archive(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.archive(u.userId, id, req.ip); }
}

@Controller('student/materials')
@Roles('STUDENT')
export class StudentMaterialsController {
  constructor(private s: MaterialsService) {}
  @Get() mine(@CurrentUser() u: AuthUser, @Req() req: any) { return this.s.forStudent(u.userId, base(req)); }
}
