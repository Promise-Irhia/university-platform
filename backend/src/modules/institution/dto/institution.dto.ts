import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

export class CreateFacultyDto {
  @IsString() @IsNotEmpty() @MaxLength(200) name: string;
  @IsString() @IsNotEmpty() @MaxLength(30) code: string;
}
export class UpdateFacultyDto extends PartialType(CreateFacultyDto) {
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class CreateDepartmentDto {
  @IsUUID() facultyId: string;
  @IsString() @IsNotEmpty() @MaxLength(200) name: string;
  @IsString() @IsNotEmpty() @MaxLength(30) code: string;
}
export class UpdateDepartmentDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) name?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(30) code?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class CreateProgrammeDto {
  @IsUUID() departmentId: string;
  @IsString() @IsNotEmpty() @MaxLength(200) name: string;
  @IsString() @IsNotEmpty() @MaxLength(30) code: string;
  @IsOptional() @IsInt() @Min(1) @Max(10) durationYears?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1000) entryLevel?: number;
  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z0-9]{2,10}$/, { message: 'matricCode must be 2-10 letters or digits' }) matricCode?: string;
}
export class UpdateProgrammeDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) name?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(30) code?: string;
  @IsOptional() @IsInt() @Min(1) @Max(10) durationYears?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1000) entryLevel?: number;
  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z0-9]{2,10}$/, { message: 'matricCode must be 2-10 letters or digits' }) matricCode?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
