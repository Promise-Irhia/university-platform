import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import { CreateLecturerDto, SetUserStatusDto } from './dto/people.dto';
import { PeopleService } from './people.service';

@Controller('admin')
@Roles('ADMIN')
export class PeopleController {
  constructor(private s: PeopleService) {}

  @Get('students') @RequirePermissions('student.read')
  students(@CurrentUser() u: AuthUser, @Query('search') search?: string, @Query('page') page?: string) {
    return this.s.listStudents(u.institutionId, search, Number(page) || 1);
  }

  @Get('lecturers') @RequirePermissions('lecturer.read')
  lecturers(@CurrentUser() u: AuthUser, @Query('page') page?: string) {
    return this.s.listLecturers(u.institutionId, Number(page) || 1);
  }

  @Post('lecturers') @RequirePermissions('lecturer.manage')
  createLecturer(@CurrentUser() u: AuthUser, @Body() dto: CreateLecturerDto, @Req() req: any) {
    return this.s.createLecturer(u, dto, req.ip);
  }

  @Patch('users/:id/status') @RequirePermissions('user.suspend')
  setStatus(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetUserStatusDto, @Req() req: any) {
    return this.s.setUserStatus(u, id, dto, req.ip);
  }
}
