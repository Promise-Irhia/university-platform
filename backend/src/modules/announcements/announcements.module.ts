import { Module } from '@nestjs/common';
import { AdminAnnouncementsController, LecturerAnnouncementsController, StudentAnnouncementsController } from './announcements.controllers';
import { AnnouncementsService } from './announcements.service';

@Module({ controllers: [AdminAnnouncementsController, LecturerAnnouncementsController, StudentAnnouncementsController], providers: [AnnouncementsService] })
export class AnnouncementsModule {}
