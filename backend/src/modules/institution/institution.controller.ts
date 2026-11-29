import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import {
  CreateDepartmentDto, CreateFacultyDto, CreateProgrammeDto,
  UpdateDepartmentDto, UpdateFacultyDto, UpdateProgrammeDto,
} from './dto/institution.dto';
import { InstitutionService } from './institution.service';

@Controller('admin')
@Roles('ADMIN')
export class InstitutionController {
  constructor(private s: InstitutionService) {}

  @Get('faculties') faculties(@CurrentUser() u: AuthUser) { return this.s.listFaculties(u.institutionId); }
  @Post('faculties') @RequirePermissions('institution.manage') createFaculty(@CurrentUser() u: AuthUser, @Body() d: CreateFacultyDto) { return this.s.createFaculty(u, d); }
  @Patch('faculties/:id') @RequirePermissions('institution.manage') updateFaculty(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateFacultyDto) { return this.s.updateFaculty(u, id, d); }

  @Get('departments') departments(@CurrentUser() u: AuthUser) { return this.s.listDepartments(u.institutionId); }
  @Post('departments') @RequirePermissions('institution.manage') createDepartment(@CurrentUser() u: AuthUser, @Body() d: CreateDepartmentDto) { return this.s.createDepartment(u, d); }
  @Patch('departments/:id') @RequirePermissions('institution.manage') updateDepartment(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateDepartmentDto) { return this.s.updateDepartment(u, id, d); }

  @Get('programmes') programmes(@CurrentUser() u: AuthUser) { return this.s.listProgrammes(u.institutionId); }
  @Post('programmes') @RequirePermissions('institution.manage') createProgramme(@CurrentUser() u: AuthUser, @Body() d: CreateProgrammeDto) { return this.s.createProgramme(u, d); }
  @Patch('programmes/:id') @RequirePermissions('institution.manage') updateProgramme(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateProgrammeDto) { return this.s.updateProgramme(u, id, d); }
}
