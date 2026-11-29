import { Module } from '@nestjs/common';
import { IdGenerationController } from './id-generation.controller';
import { IdGenerationService } from './id-generation.service';

@Module({ providers: [IdGenerationService], controllers: [IdGenerationController], exports: [IdGenerationService] })
export class IdGenerationModule {}
