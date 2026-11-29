import { Body, Controller, Get, Post } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsOptional, IsUUID } from 'class-validator';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser } from '../../common/decorators';
import { NotificationsService } from './notifications.service';

class MarkReadDto {
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true }) ids?: string[];
}

@Controller('me/notifications')
export class NotificationsController {
  constructor(private s: NotificationsService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.s.list(u.userId); }
  @Post('read') read(@CurrentUser() u: AuthUser, @Body() d: MarkReadDto) { return this.s.markRead(u.userId, d.ids); }
}
