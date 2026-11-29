import { IsIn, IsInt, IsLatitude, IsLongitude, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class CreateAttendanceSessionDto {
  @IsUUID() offeringId: string;
  @IsLatitude() latitude: number;
  @IsLongitude() longitude: number;
  @IsNumber() @Min(0) @Max(100000) accuracy: number;
  @IsInt() @Min(1) @Max(5000) radiusM: number;
  @IsInt() @Min(0) @Max(600) graceMinutes: number;
  @IsInt() @Min(1) @Max(1440) registrationMinutes: number;
  @IsInt() @Min(1) @Max(1440) durationMinutes: number;
  @IsOptional() @IsString() @MaxLength(50) classGroup?: string;
}
export class ScanDto {
  @IsString() @IsNotEmpty() @MaxLength(300) payload: string;
  @IsLatitude() latitude: number;
  @IsLongitude() longitude: number;
  @IsNumber() @Min(0) @Max(100000) accuracy: number;
}
export class ExtendDto {
  @IsInt() @Min(1) @Max(600) minutes: number;
}
export class CorrectionDto {
  @IsIn(['PRESENT', 'LATE', 'EXCUSED', 'ABSENT']) status: 'PRESENT' | 'LATE' | 'EXCUSED' | 'ABSENT';
  @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}
