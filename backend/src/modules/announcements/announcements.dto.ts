import { IsBoolean, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { AnnouncementAudience } from '@prisma/client';

export class AdminAnnouncementDto {
  @IsString() @IsNotEmpty() @MaxLength(150) title: string;
  @IsString() @IsNotEmpty() @MaxLength(3000) body: string;
  @IsEnum(AnnouncementAudience) audience: AnnouncementAudience;
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsUUID() programmeId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(1000) level?: number;
  @IsOptional() @IsUUID() offeringId?: string;
  @IsOptional() @IsBoolean() isEmergency?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(365) expiresInDays?: number;
}
export class LecturerAnnouncementDto {
  @IsUUID() offeringId: string;
  @IsString() @IsNotEmpty() @MaxLength(150) title: string;
  @IsString() @IsNotEmpty() @MaxLength(3000) body: string;
}
