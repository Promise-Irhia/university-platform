import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class SubmitAppealDto {
  @IsIn(['PRESENT', 'LATE', 'EXCUSED']) requestedStatus: 'PRESENT' | 'LATE' | 'EXCUSED';
  @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}
export class DecideAppealDto {
  @IsBoolean() accept: boolean;
  @IsOptional() @IsIn(['PRESENT', 'LATE', 'EXCUSED']) status?: 'PRESENT' | 'LATE' | 'EXCUSED';
  @IsOptional() @IsString() @MaxLength(500) response?: string;
}
