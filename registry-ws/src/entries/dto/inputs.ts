import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { DetailInputDto, MAX_DETAIL_INPUTS, OriginDto } from '../../details/dto';
import { DOME_FIELD_PATHS } from '../../scoring/fields';
import { LIMITS } from '../../schema-document/limits';
import { AUTHORSHIPS } from '../authorship';
import type { Authorship } from '../authorship';
import { PUBLIC_STATUSES } from './views';
import type { PublicStatus } from './views';

const REV = { description: 'The rev of the copy this change was made from.' };

export class PublicationInputDto {
  @ApiPropertyOptional({ maxLength: LIMITS.title })
  @IsOptional()
  @IsString()
  @MaxLength(LIMITS.title)
  title?: string;

  @ApiPropertyOptional({ maxLength: LIMITS.authors })
  @IsOptional()
  @IsString()
  @MaxLength(LIMITS.authors)
  authors?: string;

  @ApiPropertyOptional({
    description: 'Accepted and ignored. The server sets the journal from the identifier.',
    maxLength: LIMITS.journal,
  })
  @IsOptional()
  @IsString()
  @MaxLength(LIMITS.journal)
  journal?: string;

  @ApiPropertyOptional({ example: '2024' })
  @IsOptional()
  @IsString()
  @Matches(/^(\d{4})?$/, { message: 'The year must have four digits.' })
  year?: string;

  @ApiPropertyOptional({ maxLength: LIMITS.doi })
  @IsOptional()
  @IsString()
  @MaxLength(LIMITS.doi)
  doi?: string;

  @ApiPropertyOptional({ maxLength: LIMITS.pmid })
  @IsOptional()
  @IsString()
  @MaxLength(LIMITS.pmid)
  pmid?: string;

  @ApiPropertyOptional({ maxLength: LIMITS.pmid })
  @IsOptional()
  @IsString()
  @MaxLength(LIMITS.pmid)
  pmcid?: string;

  @ApiPropertyOptional({ type: [String], maxItems: LIMITS.tags })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(LIMITS.tags)
  @IsString({ each: true })
  @MaxLength(LIMITS.tag, { each: true })
  tags?: string[];
}

export class AnswerInputDto extends OriginDto {
  @ApiProperty({ enum: DOME_FIELD_PATHS })
  @IsIn(DOME_FIELD_PATHS)
  path!: string;

  @ApiProperty({ maxLength: LIMITS.answer })
  @IsString()
  @MaxLength(LIMITS.answer)
  value!: string;
}

export class CreateEntryDto {
  @ApiPropertyOptional({ maxLength: LIMITS.identifier, example: '10.1000/example' })
  @IsOptional()
  @IsString()
  @MaxLength(LIMITS.identifier)
  identifier?: string;

  @ApiPropertyOptional({ type: PublicationInputDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PublicationInputDto)
  publication?: PublicationInputDto;
}

export class RevDto {
  @ApiProperty(REV)
  @IsInt()
  @Min(0)
  rev!: number;
}

export class SaveWorkingDto extends RevDto {
  @ApiPropertyOptional({ type: PublicationInputDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PublicationInputDto)
  publication?: PublicationInputDto;

  @ApiPropertyOptional({ type: [AnswerInputDto], maxItems: 21 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(DOME_FIELD_PATHS.length)
  @ArrayUnique((a: AnswerInputDto) => a?.path, { message: 'Each answer may appear once.' })
  @ValidateNested({ each: true })
  @Type(() => AnswerInputDto)
  answers?: AnswerInputDto[];

  @ApiPropertyOptional({ type: [DetailInputDto], maxItems: MAX_DETAIL_INPUTS })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_DETAIL_INPUTS)
  @ValidateNested({ each: true })
  @Type(() => DetailInputDto)
  details?: DetailInputDto[];

  @ApiPropertyOptional({ maxLength: LIMITS.changeNote })
  @IsOptional()
  @IsString()
  @MaxLength(LIMITS.changeNote)
  changeNote?: string;
}

export class SubmitDto extends RevDto {
  @ApiPropertyOptional({ maxLength: LIMITS.changeNote })
  @IsOptional()
  @IsString()
  @MaxLength(LIMITS.changeNote)
  changeNote?: string;

  @ApiPropertyOptional({
    description:
      'The sender says they are an author of the paper. Shown to reviewers when the paper has another entry.',
  })
  @IsOptional()
  @IsBoolean()
  submitterIsAuthor?: boolean;
}

export class ReasonDto {
  @ApiProperty({ maxLength: LIMITS.reason })
  @IsString()
  @Matches(/\S/, { message: 'Please give a reason.' })
  @MaxLength(LIMITS.reason)
  reason!: string;
}

export class PageQueryDto {
  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000)
  skip: number = 0;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}

/** `score` is the old name of `score_high`. */
export const ENTRY_SORTS = [
  'relevance',
  'newest',
  'oldest',
  'score_high',
  'score_low',
  'score',
  'title',
] as const;

/** Long enough for a whole title. */
const MAX_SEARCH = 300;

export class ListEntriesDto extends PageQueryDto {
  @ApiPropertyOptional({
    description:
      'Words, a name, a DOI, a PMID or an entry id. Quote marks ask for an exact phrase, and a star for the beginning of a word.',
    maxLength: MAX_SEARCH,
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_SEARCH)
  q?: string;

  @ApiPropertyOptional({ description: 'A journal id.', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  journal?: string;

  @ApiPropertyOptional({ example: '2024' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}$/, { message: 'The year must have four digits.' })
  year?: string;

  @ApiPropertyOptional({ example: '2015', description: 'The first year of a range.' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}$/, { message: 'The first year must have four digits.' })
  yearFrom?: string;

  @ApiPropertyOptional({ example: '2024', description: 'The last year of a range.' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}$/, { message: 'The last year must have four digits.' })
  yearTo?: string;

  @ApiPropertyOptional({
    enum: AUTHORSHIPS,
    description: 'AI assisted, or written by people.',
  })
  @IsOptional()
  @IsIn(AUTHORSHIPS)
  authorship?: Authorship;

  @ApiPropertyOptional({ minimum: 0, maximum: 21 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(21)
  minScore?: number;

  @ApiPropertyOptional({
    enum: ENTRY_SORTS,
    description: 'Relevance when there is a search, and newest when there is none.',
  })
  @IsOptional()
  @IsIn(ENTRY_SORTS)
  sort?: (typeof ENTRY_SORTS)[number];
}

export class MyEntriesDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: PUBLIC_STATUSES })
  @IsOptional()
  @IsIn(PUBLIC_STATUSES)
  state?: PublicStatus;
}

export class CompareQueryDto {
  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  from!: number;

  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  to!: number;
}
