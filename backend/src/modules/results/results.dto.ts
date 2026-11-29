import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class BandDto {
  @IsString() @IsNotEmpty() @MaxLength(4) grade: string;
  @IsNumber() @Min(0) @Max(100) minScore: number;
  @IsNumber() @Min(0) @Max(10) points: number;
  @IsBoolean() isPass: boolean;
}
export class ScaleDto {
  @IsString() @IsNotEmpty() @MaxLength(80) name: string;
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(15) @ValidateNested({ each: true }) @Type(() => BandDto) bands: BandDto[];
}
export class RulesDto {
  @IsInt() @Min(1) @Max(99) caMax: number;
  @IsInt() @Min(1) @Max(99) examMax: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10) probationBelow?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(10) withdrawalBelow?: number | null;
}
export class OpenSheetDto {
  @IsUUID() offeringId: string;
}
export class ScoreDto {
  @IsUUID() studentId: string;
  @IsOptional() @IsNumber() ca?: number | null;
  @IsOptional() @IsNumber() exam?: number | null;
}
export class ScoresDto {
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => ScoreDto) scores: ScoreDto[];
}
export class ReviewDto {
  @IsBoolean() approve: boolean;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class DecisionDto extends ReviewDto {
  @IsOptional() @IsBoolean() publish?: boolean;
}
export class AmendDto {
  @IsOptional() @IsNumber() ca?: number;
  @IsOptional() @IsNumber() exam?: number;
  @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}
