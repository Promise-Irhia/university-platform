import { Module } from '@nestjs/common';
import { AdminAttendanceController, LecturerAttendanceController, StudentAttendanceController } from './attendance.controllers';
import { AttendanceReportsService } from './attendance-reports.service';
import { AdminReportsController, DownloadController, LecturerReportsController, StudentSummaryController } from './attendance-reports.controllers';
import { AttendanceService } from './attendance.service';
import { LecturerAppealsController, StudentAppealsController } from './attendance-appeals.controllers';
import { AppealsService } from './attendance-appeals.service';

@Module({
  controllers: [
    LecturerAttendanceController, StudentAttendanceController, AdminAttendanceController,
    LecturerReportsController, AdminReportsController, StudentSummaryController, DownloadController,
    StudentAppealsController, LecturerAppealsController,
  ],
  providers: [AttendanceService, AttendanceReportsService, AppealsService],
})
export class AttendanceModule {}
