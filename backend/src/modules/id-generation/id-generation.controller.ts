import { Body, Controller, Get, Param, ParseEnumPipe, Post, Put, Req } from '@nestjs/common';
import { IdKind } from '@prisma/client';
import { AuthUser } from '../../common/auth-user';
import { CurrentUser, RequirePermissions, Roles } from '../../common/decorators';
import { IdConfigDto } from './dto/id-config.dto';
import { IdGenerationService } from './id-generation.service';

@Controller('admin/id-config')
@Roles('ADMIN')
export class IdGenerationController {
  constructor(private ids: IdGenerationService) {}

  @Get()
  @RequirePermissions('idconfig.read')
  get(@CurrentUser() u: AuthUser) { return this.ids.getActiveConfigs(u.institutionId); }

  @Post(':kind/preview')
  @RequirePermissions('idconfig.read')
  preview(@CurrentUser() u: AuthUser, @Param('kind', new ParseEnumPipe(IdKind)) kind: IdKind, @Body() dto: IdConfigDto) {
    return this.ids.preview(u.institutionId, kind, dto);
  }

  @Put(':kind')
  @RequirePermissions('idconfig.update')
  update(@CurrentUser() u: AuthUser, @Param('kind', new ParseEnumPipe(IdKind)) kind: IdKind, @Body() dto: IdConfigDto, @Req() req: any) {
    return this.ids.updateConfig(u.userId, u.institutionId, kind, dto, req.ip);
  }
}
