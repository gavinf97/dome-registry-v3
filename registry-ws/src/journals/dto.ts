import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class JournalSearchDto {
  @ApiPropertyOptional({
    maxLength: 200,
    description: 'Part of a name or abbreviation, or an ISSN. Empty lists journals in use.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 100_000, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000)
  skip?: number;
}

export class JournalDto {
  @ApiProperty({ example: '101285081' }) id!: string;
  @ApiProperty({ example: 'PloS one' }) name!: string;
  @ApiPropertyOptional({ example: 'PLoS One' }) abbreviation?: string;
  @ApiProperty({ type: [String], example: ['1932-6203'] }) issns!: string[];
  @ApiProperty({ enum: ['journal', 'preprint', 'other'] }) kind!: 'journal' | 'preprint' | 'other';
  @ApiProperty({ description: 'True when the journal has its own review team.' }) active!: boolean;
  @ApiProperty({ description: 'Published entries.' }) entries!: number;
  @ApiProperty({ description: 'The journal asks for Registry entries when it publishes.' })
  usesRegistry!: boolean;
  @ApiPropertyOptional({ description: 'The exact name in DOME Observatory, when it is there.' })
  observatoryName?: string;
}

export class JournalCuratorDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiPropertyOptional() orcid?: string;
}

export class JournalDetailDto extends JournalDto {
  @ApiProperty({ type: [JournalCuratorDto], description: 'Curators who show their name.' })
  curators!: JournalCuratorDto[];
}

export class NewJournalRequestDto {
  @ApiProperty({ maxLength: 300 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Please give the name of the journal.' })
  @MaxLength(300)
  name!: string;

  @ApiPropertyOptional({ maxLength: 20, example: '1932-6203' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  issn?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  url?: string;

  @ApiPropertyOptional({ maxLength: 64, description: 'The short id of your entry.' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  entryId?: string;
}

export class JournalRequestMadeDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ['open'] }) state!: 'open';
}
