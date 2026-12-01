import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches, MaxLength } from 'class-validator';
import type { Task } from './events';
import { MODEL_ID, OWN_KEY_PRESETS } from './presets';

export const TASKS: readonly Task[] = ['answers', 'details'];
export const CHOICES = ['default', ...OWN_KEY_PRESETS.map((p) => p.id)];

/** The text fields of the form. The files are checked by the upload interceptor. */
export class RunCopilotDto {
  @ApiProperty({ description: 'The public id of the entry' })
  @Matches(/^[A-Za-z0-9_-]{1,64}$/, { message: 'entryId is not a valid id' })
  entryId!: string;

  @ApiProperty({ enum: CHOICES })
  @IsIn(CHOICES)
  choice!: string;

  @ApiPropertyOptional({ description: 'Needed with an own key, as the provider writes it.' })
  @IsOptional()
  @MaxLength(100)
  @Matches(MODEL_ID, { message: 'model is not a valid model id' })
  model?: string;

  @ApiProperty({ description: 'The version of the notice the person agreed to' })
  @MaxLength(50)
  @Matches(/^[A-Za-z0-9.-]+$/)
  consentVersion!: string;

  @ApiPropertyOptional({ enum: TASKS, description: 'Answers when it is left out.' })
  @IsOptional()
  @IsIn(TASKS)
  task?: Task;

  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  useOpenFullText?: string;

  @ApiPropertyOptional({ type: 'array', items: { type: 'string', format: 'binary' } })
  @IsOptional()
  @IsIn([]) // Files only. A text field with this name is refused.
  pdf?: unknown;
}

class DefaultModelDto {
  @ApiProperty() provider!: string;
  @ApiProperty() model!: string;
  @ApiProperty() company!: string;
  @ApiProperty() country!: string;
  @ApiProperty({ type: [String] }) disclosure!: readonly string[];
  @ApiProperty() consentVersion!: string;
  @ApiProperty({ description: 'An answers run and a details run each count as one run.' })
  runsLeftToday!: number;
  @ApiProperty({ description: 'The daily limit of each person on the default model.' })
  runsPerDay!: number;
  @ApiProperty() available!: boolean;
  @ApiPropertyOptional() reason?: string;
}

class OwnKeyDto {
  @ApiProperty() id!: string;
  @ApiProperty() label!: string;
  @ApiProperty() keyUrl!: string;
  @ApiProperty({ description: 'Where the provider lists the names of its models.' })
  modelsUrl!: string;
}

export class CopilotOptionsDto {
  @ApiProperty({ type: DefaultModelDto }) default!: DefaultModelDto;
  @ApiProperty({ type: [OwnKeyDto] }) ownKey!: readonly OwnKeyDto[];
  @ApiProperty() maxPdfMb!: number;
}

export class LatestRunQueryDto {
  @ApiProperty({ description: 'The public id of the entry.' })
  @Matches(/^[A-Za-z0-9_-]{1,64}$/)
  entryId!: string;
}

export class CopilotWarningDto {
  @ApiProperty() text!: string;
  @ApiProperty({ type: [Number], description: 'Pages of the paper, when they are known.' })
  pages!: number[];
}

export class KeptRunDto {
  @ApiProperty() runId!: string;
  @ApiProperty({ enum: ['running', 'done', 'failed', 'cancelled'] })
  state!: 'running' | 'done' | 'failed' | 'cancelled';
  @ApiProperty() model!: string;
  @ApiProperty() startedAt!: Date;
  @ApiProperty({ type: [CopilotWarningDto], description: 'Anything odd in the paper.' })
  warnings!: CopilotWarningDto[];
  @ApiProperty({
    type: 'array',
    items: { type: 'object', additionalProperties: true },
    description: 'What the final check found. Each one has kind, paths, reason and changed.',
  })
  reviews!: Record<string, unknown>[];
  @ApiProperty({
    type: 'array',
    items: { type: 'object', additionalProperties: true },
    description: 'Publication details printed in the paper. Each one has field, value and page.',
  })
  publication!: Record<string, unknown>[];
  @ApiPropertyOptional() finishedAt?: Date;
  @ApiPropertyOptional({ description: 'When the kept answers are deleted.' }) expiresAt?: Date;
  @ApiProperty({ enum: TASKS, description: 'What the run drafted.' }) task!: Task;
  @ApiPropertyOptional({
    type: 'array',
    items: { type: 'object', additionalProperties: true },
    description:
      'For an answers run. Each one has path, value, quote, page, document, quoteVerified and proof.',
  })
  answers?: Record<string, unknown>[];
  @ApiPropertyOptional({
    type: 'array',
    items: { type: 'object', additionalProperties: true },
    description:
      'For a details run. Each one has path, key, value, quote, page, document, quoteVerified and proof.',
  })
  details?: Record<string, unknown>[];
}

export class LatestRunDto {
  @ApiProperty({ type: KeptRunDto, nullable: true }) run!: KeptRunDto | null;
}
