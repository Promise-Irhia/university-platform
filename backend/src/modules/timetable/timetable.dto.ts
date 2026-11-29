import { IsBoolean, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { TimetableChange } from '@prisma/client';

const TIME = /^\d{1,2}:\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class SlotDto {
  @IsUUID() offeringId: string;
  @IsInt() @Min(1) @Max(7) dayOfWeek: number;
  @Matches(TIME, { message: 'start must look like 09:30' }) start: string;
  @Matches(TIME, { message: 'end must look like 11:00' }) end: string;
  @IsOptional() @IsUUID() venueId?: string;
  @IsOptional() @IsString() @MaxLength(50) classGroup?: string;
  @IsOptional() @IsBoolean() acceptStudentClash?: boolean;
}
export class UpdateSlotDto {
  @IsOptional() @IsInt() @Min(1) @Max(7) dayOfWeek?: number;
  @IsOptional() @Matches(TIME) start?: string;
  @IsOptional() @Matches(TIME) end?: string;
  @IsOptional() @IsUUID() venueId?: string;
  @IsOptional() @IsString() @MaxLength(50) classGroup?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsBoolean() acceptStudentClash?: boolean;
}
export class VenueDto {
  @IsString() @IsNotEmpty() @MaxLength(100) name: string;
  @IsOptional() @IsInt() @Min(1) @Max(100000) capacity?: number;
}
export class UpdateVenueDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(100) name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100000) capacity?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class ExceptionDto {
  @Matches(DATE, { message: 'date must look like 2026-11-23' }) date: string;
  @IsEnum(TimetableChange) change: TimetableChange;
  @IsOptional() @Matches(TIME) newStart?: string;
  @IsOptional() @Matches(TIME) newEnd?: string;
  @IsOptional() @IsUUID() newVenueId?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
