import { Module } from '@nestjs/common';
import { AssignmentsModule } from '../assignments/assignments.module';
import { AdminPlansController, LecturerPlansController, PlansDownloadController, StudentPlansController } from './plans.controllers';
import { PlansService } from './plans.service';

@Module({
  imports: [AssignmentsModule],
  controllers: [AdminPlansController, LecturerPlansController, StudentPlansController, PlansDownloadController],
  providers: [PlansService],
})
export class TimetablePlansModule {}
