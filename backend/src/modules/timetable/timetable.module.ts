import { Module } from '@nestjs/common';
import { AdminTimetableController, LecturerTimetableController, StudentTimetableController } from './timetable.controllers';
import { TimetableService } from './timetable.service';

@Module({ controllers: [AdminTimetableController, StudentTimetableController, LecturerTimetableController], providers: [TimetableService] })
export class TimetableModule {}
