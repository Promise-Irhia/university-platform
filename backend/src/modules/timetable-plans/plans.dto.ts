import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { CorrectionKind, TimetableKind } from '@prisma/client';

const TIME = /^\d{1,2}:\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class CreatePlanDto {
  @IsUUID() semesterId: string;
  @IsEnum(TimetableKind) kind: TimetableKind;
  @IsString() @IsNotEmpty() @MaxLength(150) title: string;
}
export class EntryDto {
  @IsUUID() offeringId: string;
  @IsOptional() @IsInt() @Min(1) @Max(7) dayOfWeek?: number;
  @IsOptional() @Matches(DATE) date?: string;
  @Matches(TIME, { message: 'start must look like 09:30' }) start: string;
  @Matches(TIME, { message: 'end must look like 11:00' }) end: string;
  @IsOptional() @IsUUID() venueId?: string;
  @IsOptional() @IsString() @MaxLength(80) studentGroup?: string;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUUID('all', { each: true }) staffIds?: string[];
}
export class UpdateEntryDto {
  @IsOptional() @IsUUID() offeringId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(7) dayOfWeek?: number;
  @IsOptional() @Matches(DATE) date?: string;
  @IsOptional() @Matches(TIME) start?: string;
  @IsOptional() @Matches(TIME) end?: string;
  @IsOptional() @IsUUID() venueId?: string;
  @IsOptional() @IsBoolean() clearVenue?: boolean;
  @IsOptional() @IsString() @MaxLength(80) studentGroup?: string;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUUID('all', { each: true }) staffIds?: string[];
}
export class ImportRowDto {
  @IsString() @IsNotEmpty() @MaxLength(30) code: string;
  @IsOptional() @IsInt() @Min(1) @Max(7) dayOfWeek?: number;
  @IsOptional() @Matches(DATE) date?: string;
  @Matches(TIME) start: string;
  @Matches(TIME) end: string;
  @IsOptional() @IsUUID() venueId?: string;
  @IsOptional() @IsString() @MaxLength(80) studentGroup?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUUID('all', { each: true }) staffIds?: string[];
}
export class ImportDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => ImportRowDto) rows: ImportRowDto[];
  @IsOptional() @IsBoolean() replace?: boolean;
}
export class NoteDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class DecisionDto {
  @IsBoolean() approve: boolean;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsBoolean() publish?: boolean;
}
export class OverrideDto {
  @IsString() @IsNotEmpty() @MaxLength(300) conflictKey: string;
  @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}
export class CorrectionDto {
  @IsOptional() @IsUUID() entryId?: string;
  @IsEnum(CorrectionKind) kind: CorrectionKind;
  @IsString() @IsNotEmpty() @MaxLength(1000) message: string;
}
export class RespondDto {
  @IsIn(['ADDRESSED', 'DECLINED']) status: 'ADDRESSED' | 'DECLINED';
  @IsString() @IsNotEmpty() @MaxLength(1000) response: string;
}
