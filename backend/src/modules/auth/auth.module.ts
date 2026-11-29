import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { JwtAuthGuard, PermissionsGuard, RolesGuard } from '../../common/guards';
import { IdGenerationModule } from '../id-generation/id-generation.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { MfaService } from './mfa.service';

@Module({
  imports: [JwtModule.register({}), IdGenerationModule],
  controllers: [AuthController],
  providers: [
    AuthService, MfaService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AuthModule {}
