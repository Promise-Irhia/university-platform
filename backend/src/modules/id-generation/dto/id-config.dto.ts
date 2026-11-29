import { IsEnum, IsIn, IsInt, Matches, Max, Min } from 'class-validator';
import { YearFormat, YearSource } from '@prisma/client';

export class IdConfigDto {
  @Matches(/^[A-Za-z0-9]{1,10}$/, { message: 'prefix must be 1-10 letters/digits' })
  prefix: string;

  @IsIn(['', '-', '_', '.'])
  separator: string;

  @IsEnum(YearFormat)
  yearFormat: YearFormat;

  @IsEnum(YearSource)
  yearSource: YearSource;

  @IsInt() @Min(3) @Max(10)
  sequenceLength: number;
}
