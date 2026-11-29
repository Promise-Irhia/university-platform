import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsNotEmpty, IsNumber,
  IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { CourseCategory, CourseOutcome } from '@prisma/client';

export class CreateSessionDto {
  @IsString() @IsNotEmpty() @MaxLength(30) name: string;
  @IsDateString() startDate: string;
  @IsDateString() endDate: string;
}
export class CreateSemesterDto {
  @IsUUID() sessionId: string;
  @IsString() @IsNotEmpty() @MaxLength(50) name: string;
  @IsInt() @Min(1) @Max(4) number: number;
  @IsDateString() startDate: string;
  @IsDateString() endDate: string;
  @IsOptional() @IsDateString() registrationOpensAt?: string;
  @IsOptional() @IsDateString() registrationClosesAt?: string;
  @IsOptional() @IsBoolean() isCurrent?: boolean;
}
export class UpdateSemesterDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(50) name?: string;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsDateString() endDate?: string;
  @IsOptional() @IsDateString() registrationOpensAt?: string;
  @IsOptional() @IsDateString() registrationClosesAt?: string;
  @IsOptional() @IsBoolean() isCurrent?: boolean;
}
export class CreateCourseDto {
  @IsString() @IsNotEmpty() @MaxLength(30) code: string;
  @IsString() @IsNotEmpty() @MaxLength(200) title: string;
  @IsInt() @Min(0) @Max(20) credits: number;
  @IsOptional() @IsUUID() departmentId?: string;
}
export class UpdateCourseDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) title?: string;
  @IsOptional() @IsInt() @Min(0) @Max(20) credits?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsUUID() departmentId?: string;
}
export class SetPrerequisitesDto {
  @IsArray() @ArrayMaxSize(20) @IsUUID('all', { each: true }) prerequisiteIds: string[];
}
export class TargetDto {
  @IsUUID() programmeId: string;
  @IsInt() @Min(1) @Max(1000) level: number;
  @IsEnum(CourseCategory) category: CourseCategory;
}
export class CreateOfferingDto {
  @IsUUID() courseId: string;
  @IsUUID() semesterId: string;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => TargetDto) targets: TargetDto[];
}
export class SetTargetsDto {
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => TargetDto) targets: TargetDto[];
}
export class SetOpenDto {
  @IsBoolean() isOpen: boolean;
}
export class CreatePolicyDto {
  @IsOptional() @IsUUID() semesterId?: string;
  @IsOptional() @IsUUID() programmeId?: string;
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(1000) level?: number;
  @IsInt() @Min(0) @Max(100) minCredits: number;
  @IsInt() @Min(1) @Max(100) maxCredits: number;
}
export class UpdatePolicyDto {
  @IsBoolean() isActive: boolean;
}
export class CreateAssignmentDto {
  @IsUUID() lecturerId: string;
  @IsUUID() offeringId: string;
}
export class StudentAcademicDto {
  @IsOptional() @IsUUID() programmeId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(1000) currentLevel?: number;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(50) matricNumber?: string;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
export class HistoryDto {
  @IsUUID() courseId: string;
  @IsString() @IsNotEmpty() @MaxLength(30) sessionLabel: string;
  @IsEnum(CourseOutcome) outcome: CourseOutcome;
  @IsOptional() @IsString() @MaxLength(5) grade?: string;
  @IsOptional() @IsNumber() score?: number;
  @IsOptional() @IsInt() @Min(1) attemptNo?: number;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
export class CreateOverrideDto {
  @IsUUID() studentId: string;
  @IsUUID() semesterId: string;
  @IsInt() @Min(1) @Max(100) maxCredits: number;
  @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
  @IsOptional() @IsInt() @Min(1) @Max(365) validDays?: number;
}
export class SubmitRegistrationDto {
  @IsArray() @ArrayMaxSize(40) @IsUUID('all', { each: true }) offeringIds: string[];
}
