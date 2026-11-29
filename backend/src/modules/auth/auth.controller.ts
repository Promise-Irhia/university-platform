import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthUser } from '../../common/auth-user';
import { AllowWithoutMfa, AllowWithoutPasswordChange, CurrentUser, Public } from '../../common/decorators';
import { AuthService } from './auth.service';
import { ChangePasswordDto, ForgotPasswordDto, LoginDto, MfaCodeDto, MfaLoginDto, RefreshDto, RegisterDto, ResetPasswordDto } from './dto/auth.dto';
import { MfaService } from './mfa.service';

const meta = (req: any) => ({ ip: req.ip, userAgent: req.headers['user-agent'] });
const strict = { default: { limit: 10, ttl: 60000 } };
const typing = { default: { limit: 60, ttl: 60000 } };

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService, private mfa: MfaService) {}

  @Public() @Get('programmes')
  programmes() { return this.auth.programmesPublic(); }

  @Public() @Throttle(typing) @Get('programmes/detect')
  detect(@Query('matric') matric?: string) { return this.auth.detectPublic(matric); }

  @Public() @Throttle(strict) @Post('register')
  register(@Body() dto: RegisterDto, @Req() req: any) { return this.auth.register(dto, meta(req)); }

  @Public() @Throttle(strict) @Post('login')
  login(@Body() dto: LoginDto, @Req() req: any) { return this.auth.login(dto, meta(req)); }

  @Public() @Throttle(strict) @Post('refresh')
  refresh(@Body() dto: RefreshDto) { return this.auth.refresh(dto.refreshToken); }

  @Public() @Throttle(strict) @Post('mfa/verify-login')
  mfaLogin(@Body() dto: MfaLoginDto, @Req() req: any) { return this.auth.verifyMfaLogin(dto, meta(req)); }

  @AllowWithoutMfa() @Get('mfa/status')
  mfaStatus(@CurrentUser() u: AuthUser) { return this.mfa.status(u.userId); }

  @AllowWithoutMfa() @Post('mfa/setup')
  mfaSetup(@CurrentUser() u: AuthUser) { return this.mfa.setup(u.userId); }

  @AllowWithoutMfa() @Throttle(strict) @Post('mfa/enable')
  mfaEnable(@CurrentUser() u: AuthUser, @Body() dto: MfaCodeDto, @Req() req: any) { return this.mfa.enable(u.userId, dto.code, req.ip); }

  @Throttle(strict) @Post('mfa/recovery-codes')
  mfaCodes(@CurrentUser() u: AuthUser, @Body() dto: MfaCodeDto, @Req() req: any) { return this.mfa.regenerate(u.userId, dto.code, req.ip); }

  @AllowWithoutMfa() @AllowWithoutPasswordChange() @Throttle(strict) @Post('password/change')
  changePassword(@CurrentUser() u: AuthUser, @Body() dto: ChangePasswordDto, @Req() req: any) { return this.auth.changePassword(u.userId, u.sessionId, dto, req.ip); }

  @AllowWithoutMfa() @AllowWithoutPasswordChange() @Post('logout')
  logout(@CurrentUser() u: AuthUser) { return this.auth.logout(u.sessionId); }

  @Public() @Throttle(strict) @Post('password/forgot')
  forgot(@Body() dto: ForgotPasswordDto) { return this.auth.forgotPassword(dto); }

  @Public() @Throttle(strict) @Post('password/reset')
  reset(@Body() dto: ResetPasswordDto) { return this.auth.resetPassword(dto); }
}
