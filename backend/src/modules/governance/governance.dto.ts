import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class DecideDto {
  @IsBoolean() approve: boolean;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class CreateRoleDto {
  @IsString() @MinLength(2) @MaxLength(40) name: string;
  @IsOptional() @IsString() @MaxLength(200) description?: string;
  @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) permissions: string[];
}
export class SetPermissionsDto {
  @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) permissions: string[];
}
export class SetAdminRolesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @IsUUID('all', { each: true }) roleIds: string[];
}
