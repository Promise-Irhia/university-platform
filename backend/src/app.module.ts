import { Controller, Get, Header, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { Public } from './common/decorators';
import { DatabaseModule } from './database/database.module';
import { AdminExtrasModule } from './modules/admin-extras/admin-extras.module';
import { AcademicModule } from './modules/academic/academic.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { AssignmentsModule } from './modules/assignments/assignments.module';
import { GovernanceModule } from './modules/governance/governance.module';
import { AnnouncementsModule } from './modules/announcements/announcements.module';
import { MaterialsModule } from './modules/materials/materials.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { TimetablePlansModule } from './modules/timetable-plans/plans.module';
import { MailModule } from './modules/mail/mail.module';
import { ResultsModule } from './modules/results/results.module';
import { TimetableModule } from './modules/timetable/timetable.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { IdGenerationModule } from './modules/id-generation/id-generation.module';
import { InstitutionModule } from './modules/institution/institution.module';
import { PeopleModule } from './modules/people/people.module';
import { UsersModule } from './modules/users/users.module';

// The plain address. Shows that the server is up and nothing else: no version, no details.
@Controller()
class RootController {
  @Public() @Get() @Header('Content-Type', 'text/html; charset=utf-8')
  home() {
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>University Platform</title>'
      + '<style>body{font-family:system-ui,sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;color:#0f172a}'
      + 'main{text-align:center;padding:24px}h1{font-size:22px;margin:0 0 8px}p{margin:4px 0;color:#475569}</style></head>'
      + '<body><main><h1>University Platform</h1><p>The server is running.</p><p>Use the University app on your phone to sign in.</p></main></body></html>';
  }
}

@Controller('health')
class HealthController {
  @Public() @Get() ok() { return { status: 'ok' }; }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
    DatabaseModule, AuditModule, GovernanceModule, IdGenerationModule, AuthModule, UsersModule,
    InstitutionModule, PeopleModule, AcademicModule, AttendanceModule, AssignmentsModule, AdminExtrasModule, NotificationsModule, MailModule, TimetableModule, TimetablePlansModule, ResultsModule, MaterialsModule, AnnouncementsModule,
  ],
  controllers: [RootController, HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
