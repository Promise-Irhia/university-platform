import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateLecturerDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail() email: string;
  @IsString() @IsNotEmpty() @MaxLength(100) firstName: string;
  @IsString() @IsNotEmpty() @MaxLength(100) lastName: string;
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsString() @MaxLength(50) staffNumber?: string;
}
export enum SettableStatus { ACTIVE = 'ACTIVE', SUSPENDED = 'SUSPENDED' }
export class SetUserStatusDto {
  @IsEnum(SettableStatus) status: SettableStatus;
  @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}
