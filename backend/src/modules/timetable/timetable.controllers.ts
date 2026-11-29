import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import { ExceptionDto, SlotDto, UpdateSlotDto, UpdateVenueDto, VenueDto } from './timetable.dto';
import { TimetableService } from './timetable.service';

const MANAGE = 'timetable.manage';

@Controller('admin')
@Roles('ADMIN')
export class AdminTimetableController {
  constructor(private s: TimetableService) {}
  @Get('venues') venues(@CurrentUser() u: AuthUser) { return this.s.listVenues(u.institutionId); }
  @Post('venues') @RequirePermissions(MANAGE) createVenue(@CurrentUser() u: AuthUser, @Body() d: VenueDto) { return this.s.createVenue(u, d); }
  @Patch('venues/:id') @RequirePermissions(MANAGE) updateVenue(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateVenueDto) { return this.s.updateVenue(u, id, d); }

  @Get('timetable') list(@CurrentUser() u: AuthUser, @Query('semesterId', ParseUUIDPipe) semesterId: string) { return this.s.adminList(u.institutionId, semesterId); }
  @Post('timetable/slots') @RequirePermissions(MANAGE) createSlot(@CurrentUser() u: AuthUser, @Body() d: SlotDto, @Req() req: any) { return this.s.createSlot(u, d, req.ip); }
  @Patch('timetable/slots/:id') @RequirePermissions(MANAGE) updateSlot(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateSlotDto, @Req() req: any) { return this.s.updateSlot(u, id, d, req.ip); }
  @Post('timetable/slots/:id/changes') @RequirePermissions(MANAGE) change(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: ExceptionDto, @Req() req: any) { return this.s.createException(u, id, d, req.ip); }
  @Delete('timetable/changes/:id') @RequirePermissions(MANAGE) undo(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) { return this.s.deleteException(u, id, req.ip); }
}

@Controller('student/timetable')
@Roles('STUDENT')
export class StudentTimetableController {
  constructor(private s: TimetableService) {}
  @Get() mine(@CurrentUser() u: AuthUser, @Query('days') days?: string) { return this.s.forStudent(u.userId, Number(days) || 14); }
}

@Controller('lecturer/timetable')
@Roles('LECTURER')
export class LecturerTimetableController {
  constructor(private s: TimetableService) {}
  @Get() mine(@CurrentUser() u: AuthUser, @Query('days') days?: string) { return this.s.forLecturer(u.userId, Number(days) || 14); }
}
