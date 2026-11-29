import { IsBoolean, IsDateString, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class CreateAssignmentDto {
  @IsUUID() offeringId: string;
  @IsString() @IsNotEmpty() @MaxLength(200) title: string;
  @IsString() @IsNotEmpty() @MaxLength(5000) instructions: string;
  @IsNumber() @Min(1) @Max(1000) maxMarks: number;
  @IsDateString() deadline: string;
  @IsBoolean() allowLate: boolean;
  @IsOptional() @IsDateString() lateUntil?: string;
  @IsBoolean() allowResubmission: boolean;
  @IsOptional() @IsBoolean() publish?: boolean;
}
export class UpdateAssignmentDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(5000) instructions?: string;
  @IsOptional() @IsNumber() @Min(1) @Max(1000) maxMarks?: number;
  @IsOptional() @IsDateString() deadline?: string;
  @IsOptional() @IsBoolean() allowLate?: boolean;
  @IsOptional() @IsDateString() lateUntil?: string;
  @IsOptional() @IsBoolean() allowResubmission?: boolean;
}
export class GradeDto {
  @IsNumber() @Min(0) marks: number;
  @IsOptional() @IsString() @MaxLength(3000) feedback?: string;
  @IsOptional() @IsBoolean() release?: boolean;
}
export class SubmitDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
