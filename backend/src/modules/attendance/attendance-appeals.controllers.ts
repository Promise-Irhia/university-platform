import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, Roles } from '../../common/decorators';
import { DecideAppealDto, SubmitAppealDto } from './attendance-appeals.dto';
import { AppealsService } from './attendance-appeals.service';

@Controller('student/attendance')
@Roles('STUDENT')
export class StudentAppealsController {
  constructor(private s: AppealsService) {}
  @Post('records/:id/appeal') @Throttle({ default: { limit: 10, ttl: 60000 } })
  appeal(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: SubmitAppealDto, @Req() req: any) { return this.s.submit(u.userId, id, d, req.ip); }
  @Get('appeals') mine(@CurrentUser() u: AuthUser) { return this.s.mine(u.userId); }
}

@Controller('lecturer/attendance')
@Roles('LECTURER')
export class LecturerAppealsController {
  constructor(private s: AppealsService) {}
  @Get('appeals') list(@CurrentUser() u: AuthUser, @Query('status') status?: string) { return this.s.list(u.userId, status); }
  @Post('appeals/:id/decide') decide(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: DecideAppealDto, @Req() req: any) { return this.s.decide(u.userId, id, d, req.ip); }
}
