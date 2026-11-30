import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

const lower = () => Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value));

export class RegisterDto {
  @lower() @IsEmail() email: string;
  @IsString() @MinLength(10) @MaxLength(72) password: string;
  @IsString() @IsNotEmpty() @MaxLength(100) firstName: string;
  @IsString() @IsNotEmpty() @MaxLength(100) lastName: string;
  @IsOptional() @IsString() @MaxLength(50) matricNumber?: string;
  @IsOptional() @IsUUID() programmeId?: string;
}
export class LoginDto {
  @lower() @IsEmail() email: string;
  @IsString() @IsNotEmpty() password: string;
  @IsOptional() @IsString() @MaxLength(100) deviceLabel?: string;
}
export class RefreshDto {
  @IsString() @IsNotEmpty() refreshToken: string;
}
export class ForgotPasswordDto {
  @lower() @IsEmail() email: string;
}
export class ResetPasswordDto {
  @lower() @IsEmail() email: string;
  @IsString() @IsNotEmpty() @MaxLength(20) code: string;
  @IsString() @MinLength(10) @MaxLength(72) newPassword: string;
}

export class MfaLoginDto {
  @IsString() @IsNotEmpty() mfaToken: string;
  @IsString() @IsNotEmpty() @MaxLength(20) code: string;
  @IsOptional() @IsString() @MaxLength(100) deviceLabel?: string;
}
export class MfaCodeDto {
  @IsString() @IsNotEmpty() @MaxLength(20) code: string;
}

export class ChangePasswordDto {
  @IsString() @IsNotEmpty() @MaxLength(72) currentPassword: string;
  @IsString() @MinLength(10) @MaxLength(72) newPassword: string;
}
