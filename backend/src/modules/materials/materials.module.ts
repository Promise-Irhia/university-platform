import { Module } from '@nestjs/common';
import { AssignmentsModule } from '../assignments/assignments.module';
import { LecturerMaterialsController, StudentMaterialsController } from './materials.controllers';
import { MaterialsService } from './materials.service';

@Module({ imports: [AssignmentsModule], controllers: [LecturerMaterialsController, StudentMaterialsController], providers: [MaterialsService] })
export class MaterialsModule {}
