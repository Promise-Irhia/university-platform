import { Module } from '@nestjs/common';
import { IdGenerationModule } from '../id-generation/id-generation.module';
import { PeopleController } from './people.controller';
import { PeopleService } from './people.service';

@Module({ imports: [IdGenerationModule], controllers: [PeopleController], providers: [PeopleService] })
export class PeopleModule {}
