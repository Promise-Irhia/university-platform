import { Module } from '@nestjs/common';
import { AcademicAdminService } from './academic-admin.service';
import { AcademicAdminController, LecturerCoursesController, StudentRegistrationController } from './academic.controllers';
import { AcademicApprovals } from './academic-approvals';
import { RegistrationService } from './registration.service';

@Module({
  controllers: [AcademicAdminController, StudentRegistrationController, LecturerCoursesController],
  providers: [AcademicAdminService, RegistrationService, AcademicApprovals],
})
export class AcademicModule {}
