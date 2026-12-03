import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { DetailInputDto, MAX_DETAIL_INPUTS } from '../details/dto';
import { AUTHORSHIPS } from '../entries/authorship';
import type { Authorship } from '../entries/authorship';
import { PUBLIC_STATUSES } from '../entries/dto/views';
import type { PublicStatus } from '../entries/dto/views';
import { FLAG_KINDS } from '../models';
import type { FlagKind } from '../models';
import { DOME_FIELD_PATHS } from '../scoring/fields';

export const QUEUE_STATES = ['waiting', 'all', 'removal_requested', ...PUBLIC_STATUSES] as const;
export const QUEUE_SORTS = ['waiting', 'newest', 'score', 'title'] as const;

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;
const bool = ({ value }: { value: unknown }): unknown =>
  value === 'true' ? true : value === 'false' ? false : value;

export class QueueQueryDto {
  @ApiPropertyOptional({ description: 'A journal id, or "none" for entries with no journal.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  journal?: string;

  @ApiPropertyOptional({
    enum: QUEUE_STATES,
    default: 'waiting',
    description: '"waiting" is submitted entries and requests to flag or remove.',
  })
  @IsOptional()
  @IsIn(QUEUE_STATES)
  state: (typeof QUEUE_STATES)[number] = 'waiting';

  @ApiPropertyOptional({
    description: 'Entries with drafted answers, or marked as drafted with AI.',
  })
  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  ai?: boolean;

  @ApiPropertyOptional({
    description:
      'Entries that share an identifier with another entry, or were marked as a possible duplicate when sent.',
  })
  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  duplicate?: boolean;

  @ApiPropertyOptional({ enum: ['me', 'none'] })
  @IsOptional()
  @IsIn(['me', 'none'])
  assigned?: 'me' | 'none';

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({ enum: QUEUE_SORTS, default: 'waiting' })
  @IsOptional()
  @IsIn(QUEUE_SORTS)
  sort: (typeof QUEUE_SORTS)[number] = 'waiting';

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

const REV = { description: 'The rev of the copy you read.' };

export class ReviewRevDto {
  @ApiProperty(REV)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  rev!: number;
}

export class ApproveDto extends ReviewRevDto {
  @ApiPropertyOptional({ maxLength: 2000, description: 'A message to the author.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class ReviewMessageDto extends ReviewRevDto {
  @ApiProperty({ maxLength: 5000 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Please write a message to the author.' })
  @MaxLength(5000)
  message!: string;
}

export class ReviewReasonDto {
  @ApiProperty({ maxLength: 2000 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Please give a reason.' })
  @MaxLength(2000)
  reason!: string;
}

export class FlagInputDto extends ReviewReasonDto {
  @ApiProperty({ enum: FLAG_KINDS })
  @IsIn(FLAG_KINDS)
  kind!: FlagKind;
}

export class CorrectionPublicationDto {
  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  title?: string;

  @ApiPropertyOptional({ maxLength: 20000 })
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  authors?: string;

  @ApiPropertyOptional({
    description: 'Accepted and ignored. An admin sets the journal.',
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  journal?: string;

  @ApiPropertyOptional({ example: '2024' })
  @IsOptional()
  @IsString()
  @Matches(/^(\d{4})?$/, { message: 'The year must have four digits.' })
  year?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  doi?: string;

  @ApiPropertyOptional({ maxLength: 30 })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  pmid?: string;

  @ApiPropertyOptional({ maxLength: 30 })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  pmcid?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  tags?: string[];
}

export class CorrectionAnswerDto {
  @ApiProperty({ enum: DOME_FIELD_PATHS })
  @IsIn(DOME_FIELD_PATHS)
  path!: string;

  @ApiProperty({ maxLength: 20000 })
  @IsString()
  @MaxLength(20000)
  value!: string;
}

export class CorrectionDto extends ReviewRevDto {
  @ApiPropertyOptional({ type: CorrectionPublicationDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CorrectionPublicationDto)
  publication?: CorrectionPublicationDto;

  @ApiPropertyOptional({ type: [CorrectionAnswerDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(DOME_FIELD_PATHS.length)
  @ArrayUnique((answer: CorrectionAnswerDto) => answer?.path)
  @ValidateNested({ each: true })
  @Type(() => CorrectionAnswerDto)
  answers?: CorrectionAnswerDto[];

  @ApiPropertyOptional({
    type: [DetailInputDto],
    description: 'The path, key and value are used. A correction is always marked as the curator.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_DETAIL_INPUTS)
  @ValidateNested({ each: true })
  @Type(() => DetailInputDto)
  details?: DetailInputDto[];

  @ApiProperty({ maxLength: 2000 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Please give a reason.' })
  @MaxLength(2000)
  reason!: string;
}

export class NewNoteDto {
  @ApiProperty({
    enum: ['reviewers', 'owner'],
    description: '"reviewers" is private to reviewers. "owner" is a message to the author.',
  })
  @IsIn(['reviewers', 'owner'])
  audience!: 'reviewers' | 'owner';

  @ApiProperty({ maxLength: 5000 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Please write some text.' })
  @MaxLength(5000)
  text!: string;
}

/** Shapes owned by the entries folder. */
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

export class RemovalRequestDto {
  @ApiProperty() reason!: string;
}

export class QueueItemDto {
  @ApiProperty() id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() authors!: string;
  @ApiProperty() journal!: string;
  @ApiPropertyOptional({ allOf: [ref('JournalRefDto')] }) journalRef?: { id: string; name: string };
  @ApiProperty() year!: string;
  @ApiProperty() doi!: string;
  @ApiProperty({ allOf: [ref('ScoreDto')] }) score!: object;
  @ApiProperty({ type: Boolean, nullable: true }) isAiGenerated!: boolean | null;
  @ApiProperty({ enum: AUTHORSHIPS }) authorship!: Authorship;
  @ApiPropertyOptional({ description: 'Only for a DOI that can be followed.' }) doiUrl?: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) publishedAt!: Date | null;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: Date;
  @ApiProperty() version!: number;
  @ApiProperty({ enum: PUBLIC_STATUSES }) status!: PublicStatus;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) submittedAt!: Date | null;
  @ApiProperty({ description: 'Whole days since it was submitted. 0 when it is not waiting.' })
  waitingDays!: number;
  @ApiProperty({ allOf: [ref('PersonDto')], nullable: true }) submitter!: object | null;
  @ApiPropertyOptional({ allOf: [ref('PersonDto')] }) assignedTo?: object;
  @ApiProperty({ description: 'How many other entries for the same paper the caller may see.' })
  duplicates!: number;
  @ApiProperty({
    type: 'array',
    items: { type: 'object', properties: { id: { type: 'string' } } },
    description: 'Short ids of those entries.',
  })
  duplicateOf!: { id: string }[];
  @ApiProperty({
    description: 'The paper had another entry when this copy was sent for review.',
  })
  possibleDuplicate!: boolean;
  @ApiPropertyOptional({
    description: 'Only with possibleDuplicate. The sender ticked that they are an author.',
  })
  submitterIsAuthor?: boolean;
  @ApiProperty() aiAnswers!: number;
  @ApiPropertyOptional({ type: RemovalRequestDto }) removalRequested?: RemovalRequestDto;
  @ApiPropertyOptional({ allOf: [ref('FlagDto')] }) flag?: object;
}

export class QueuePageDto {
  @ApiProperty({ type: [QueueItemDto] }) items!: QueueItemDto[];
  @ApiProperty() total!: number;
  @ApiProperty() skip!: number;
  @ApiProperty() limit!: number;
  @ApiProperty({
    type: 'object',
    description: 'Entries in each state for the other filters in use.',
    additionalProperties: { type: 'number' },
  })
  counts!: Record<string, number>;
}

export class DuplicateMarkDto {
  @ApiProperty({ description: 'The sender ticked that they are an author of the paper.' })
  submitterIsAuthor!: boolean;
}

export class ReviewingDto {
  @ApiProperty({
    allOf: [ref('WorkingCopyDto')],
    description: 'The open copy. With none open, the published version.',
  })
  working!: object;
  @ApiPropertyOptional({ allOf: [ref('EntryDetailDto')] }) published?: object;
  @ApiProperty({ type: 'array', items: ref('FieldDiffDto') }) diff!: object[];
  @ApiProperty({ type: 'array', items: ref('MessageDto') }) notes!: object[];
  @ApiProperty({ type: 'array', items: ref('TrailEventDto') }) trail!: object[];
  @ApiProperty({ description: 'False when the stored trail has been changed.' })
  trailIntact!: boolean;
  @ApiProperty() locked!: boolean;
  @ApiProperty({
    type: 'array',
    items: ref('CopilotWarningDto'),
    description: 'Anything odd in the papers that Copilot read for this entry.',
  })
  copilotWarnings!: object[];
  @ApiPropertyOptional({ allOf: [ref('PersonDto')] }) assignedTo?: object;
  @ApiPropertyOptional({
    type: DuplicateMarkDto,
    description:
      'Set when the paper had another entry as this copy was sent. The other entries the caller may see are in working.duplicates.',
  })
  duplicateMark?: DuplicateMarkDto;
  @ApiProperty({
    type: 'object',
    description: 'What the caller may do now, by action name.',
    additionalProperties: { type: 'boolean' },
  })
  can!: Record<string, boolean>;
}
