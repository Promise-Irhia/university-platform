import { Module } from '@nestjs/common';
import { AdminResultsController, LecturerResultsController, StudentResultsController, TranscriptDownloadController, ResultFilesController } from './results.controllers';
import { ResultsService } from './results.service';

@Module({ controllers: [AdminResultsController, LecturerResultsController, StudentResultsController, TranscriptDownloadController, ResultFilesController], providers: [ResultsService] })
export class ResultsModule {}
