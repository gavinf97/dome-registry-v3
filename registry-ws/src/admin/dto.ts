import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { ReviewReasonDto } from '../review/dto';
import { SHORTID } from '../review/scope';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;
const bool = ({ value }: { value: unknown }): unknown =>
  value === 'true' ? true : value === 'false' ? false : value;
const ISSN = /^\d{4}-\d{3}[\dX]$/;

export class AdminPageQueryDto {
  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000)
  skip: number = 0;

  @ApiPropertyOptional({ default: 50, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 50;
}

export class AdminSearchDto extends AdminPageQueryDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q?: string;
}

export class AdminJournalsQueryDto extends AdminSearchDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(bool)
  @IsBoolean()
  active?: boolean;
}

export class AdminAuditQueryDto extends AdminPageQueryDto {
  @ApiPropertyOptional({
    maxLength: 120,
    description: 'An entry short id, or a stream such as "account:<id>" or "journal:<id>".',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  stream?: string;

  @ApiPropertyOptional({ description: 'An account id.' })
  @IsOptional()
  @IsString()
  @Matches(/^[0-9a-f]{24}$/, { message: 'actor must be an account id.' })
  actor?: string;

  @ApiPropertyOptional({ maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  action?: string;
}

export class LockDto extends ReviewReasonDto {
  @ApiProperty()
  @IsBoolean()
  locked!: boolean;
}

export class TransferDto extends ReviewReasonDto {
  @ApiProperty()
  @IsString()
  @IsMongoId()
  accountId!: string;
}

export class SetJournalDto extends ReviewReasonDto {
  @ApiProperty({ type: String, nullable: true, maxLength: 100 })
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  journalId!: string | null;
}

export class AssignDto {
  @ApiProperty({ type: String, nullable: true })
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @IsMongoId()
  accountId!: string | null;
}

export class BulkAssignDto extends AssignDto {
  @ApiProperty({ type: [String], maxItems: 100 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(SHORTID, { each: true })
  ids!: string[];
}

export class BulkAssignResultDto {
  @ApiProperty() id!: string;
  @ApiProperty() ok!: boolean;
  @ApiPropertyOptional() message?: string;
}

export class BulkAssignResultsDto {
  @ApiProperty({ type: [BulkAssignResultDto] }) results!: BulkAssignResultDto[];
}

export class PurgeDto extends ReviewReasonDto {
  @ApiProperty({ description: 'The short id, typed again.', maxLength: 64 })
  @IsString()
  @MaxLength(64)
  confirm!: string;
}

export class SuspendDto extends ReviewReasonDto {
  @ApiProperty()
  @IsBoolean()
  suspended!: boolean;
}

export class JournalChangeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Null or empty removes the mailbox.',
  })
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  )
  @IsEmail({}, { message: 'Please give one email address.' })
  @MaxLength(254)
  alertMailbox?: string | null;
}

export class NewJournalDto {
  @ApiProperty({ maxLength: 300 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  name!: string;

  @ApiProperty({ type: [String], example: ['1234-5678'] })
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(ISSN, { each: true, message: 'An ISSN looks like 1234-5678.' })
  issns!: string[];

  @ApiProperty({ enum: ['journal', 'preprint', 'other'] })
  @IsIn(['journal', 'preprint', 'other'])
  kind!: 'journal' | 'preprint' | 'other';
}

export class NewGrantDto {
  @ApiProperty()
  @IsString()
  @IsMongoId()
  accountId!: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?$/, { message: 'endsAt must be an ISO date.' })
  @IsString()
  endsAt?: string;
}

export class JournalRequestsQueryDto extends AdminPageQueryDto {
  @ApiPropertyOptional({ enum: ['open', 'added', 'declined'] })
  @IsOptional()
  @IsIn(['open', 'added', 'declined'])
  state?: 'open' | 'added' | 'declined';
}

export class JournalRequestDecisionDto {
  @ApiProperty({ enum: ['open', 'added', 'declined'] })
  @IsIn(['open', 'added', 'declined'])
  state!: 'open' | 'added' | 'declined';

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  journalId?: string;
}

export class AuditItemDto {
  @ApiProperty() stream!: string;
  @ApiPropertyOptional({ description: 'The short id, when the stream is an entry.' })
  entry?: string;
  @ApiProperty({ description: 'False when the stored trail of this stream has been changed.' })
  intact!: boolean;
  @ApiProperty() seq!: number;
  @ApiProperty({ type: String, format: 'date-time' }) at!: Date;
  @ApiProperty({ allOf: [{ $ref: '#/components/schemas/PersonDto' }], nullable: true })
  actor!: object | null;
  @ApiProperty() role!: string;
  @ApiProperty() action!: string;
  @ApiPropertyOptional() version?: number;
  @ApiProperty({ type: [String] }) changedFields!: string[];
  @ApiPropertyOptional() reason?: string;
  @ApiPropertyOptional() scoreBefore?: number;
  @ApiPropertyOptional() scoreAfter?: number;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  detail?: Record<string, unknown>;
}

export class AuditPageDto {
  @ApiProperty({ type: [AuditItemDto] }) items!: AuditItemDto[];
  @ApiProperty() total!: number;
  @ApiProperty() skip!: number;
  @ApiProperty() limit!: number;
}
