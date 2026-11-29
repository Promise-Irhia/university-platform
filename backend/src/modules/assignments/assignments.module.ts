import { Module } from '@nestjs/common';
import { AssignmentsService } from './assignments.service';
import { FilesController, LecturerAssignmentsController, LecturerSubmissionsController, StudentAssignmentsController } from './assignments.controllers';
import { FilesService } from './files.service';

@Module({
  controllers: [LecturerAssignmentsController, LecturerSubmissionsController, StudentAssignmentsController, FilesController],
  providers: [AssignmentsService, FilesService],
  exports: [FilesService],
})
export class AssignmentsModule {}
