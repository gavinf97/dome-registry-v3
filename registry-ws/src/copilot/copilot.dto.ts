import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches, MaxLength } from 'class-validator';
import { MAX_ADDRESS } from './address';
import type { Task } from './events';
import { MODES } from './modes';
import { MODEL_ID } from './presets';

export const TASKS: readonly Task[] = ['answers', 'details'];
/** `default` is the old name of `deepseek`, kept for pages and scripts that still send it. */
export const CHOICES = ['deepseek', 'ai4eosc', 'own', 'default'];
export const PIPELINES = ['1', '2'];

/** The text fields of the form. The files are checked by the upload interceptor. */
export class RunCopilotDto {
  @ApiProperty({ description: 'The public id of the entry' })
  @Matches(/^[A-Za-z0-9_-]{1,64}$/, { message: 'entryId is not a valid id' })
  entryId!: string;

  @ApiProperty({ enum: CHOICES })
  @IsIn(CHOICES)
  choice!: string;

  @ApiPropertyOptional({
    description: 'Needed with an own model: the https address of an OpenAI-compatible API.',
    example: 'https://api.example.org/v1',
  })
  @IsOptional()
  @MaxLength(MAX_ADDRESS, {
    message: `Use an address of up to ${MAX_ADDRESS} characters.`,
  })
  baseUrl?: string;

  @ApiPropertyOptional({ description: 'Needed with an own model, as the provider writes it.' })
  @IsOptional()
  @MaxLength(200)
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

  @ApiPropertyOptional({
    enum: [...MODES],
    description:
      'Only with an own model, for answers. large drafts all answers together and checks them, small drafts one area at a time, and short-context reads the passages closest to each question.',
  })
  @IsOptional()
  @IsIn([...MODES])
  mode?: string;

  @ApiPropertyOptional({
    enum: PIPELINES,
    deprecated: true,
    description: 'The old name of mode: 1 is small and 2 is large.',
  })
  @IsOptional()
  @IsIn(PIPELINES)
  pipeline?: string;

  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  useOpenFullText?: string;

  @ApiPropertyOptional({ type: 'array', items: { type: 'string', format: 'binary' } })
  @IsOptional()
  @IsIn([]) // Files only. A text field with this name is refused.
  pdf?: unknown;
}

class BuiltinModelDto {
  @ApiProperty({ enum: ['deepseek', 'ai4eosc'] }) id!: string;
  @ApiProperty() provider!: string;
  @ApiProperty() model!: string;
  @ApiProperty() company!: string;
  @ApiProperty() country!: string;
  @ApiProperty({ type: [String] }) disclosure!: readonly string[];
  @ApiProperty() consentVersion!: string;
  @ApiProperty({ description: 'An answers run and a details run each count as one run.' })
  runsLeftToday!: number;
  @ApiProperty({
    description: 'The daily limit of each person on this model, counted apart from the other.',
  })
  runsPerDay!: number;
  @ApiProperty() available!: boolean;
  @ApiPropertyOptional() reason?: string;
}

class OwnPresetDto {
  @ApiProperty() id!: string;
  @ApiProperty() label!: string;
  @ApiProperty() baseUrl!: string;
  @ApiProperty() keyUrl!: string;
  @ApiProperty({ description: 'Where the provider lists the names of its models.' })
  modelsUrl!: string;
  @ApiPropertyOptional({ description: 'One of the few shown first.' }) main?: boolean;
  @ApiPropertyOptional({ type: [String], description: 'Names of models to pick from.' })
  models?: readonly string[];
}

class OwnModelDto {
  @ApiProperty({ type: [OwnPresetDto] }) presets!: readonly OwnPresetDto[];
  @ApiProperty({ description: 'False when only the hosts of the presets can be used.' })
  customHosts!: boolean;
  @ApiProperty({ type: [String] }) disclosure!: readonly string[];
}

export class CopilotOptionsDto {
  @ApiProperty({ type: [BuiltinModelDto], description: 'The built-in models, in the order shown.' })
  builtins!: BuiltinModelDto[];
  @ApiProperty({ type: OwnModelDto }) ownModel!: OwnModelDto;
  @ApiProperty() maxPdfMb!: number;
}

/** Asks a provider for its models, with the person's own key in the X-Model-Key header. */
export class ListModelsDto {
  @ApiProperty({ description: 'The https address of an OpenAI-compatible API.' })
  @MaxLength(MAX_ADDRESS, { message: `Use an address of up to ${MAX_ADDRESS} characters.` })
  baseUrl!: string;
}

export class ModelListDto {
  @ApiProperty({ type: [String], description: 'The model names, sorted.' }) models!: string[];
}

class CopilotModeDto {
  @ApiProperty({ example: 'large' }) id!: string;
  @ApiProperty({ example: 'Large model' }) label!: string;
  @ApiProperty({ example: '1.0.0', description: 'The semantic version of its prompts.' })
  version!: string;
}

export class CopilotModesDto {
  @ApiProperty({
    type: [CopilotModeDto],
    description: 'Empty when Copilot is not available or does not list its modes.',
  })
  modes!: CopilotModeDto[];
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
  @ApiPropertyOptional({ description: 'Where an own model was called.' }) host?: string;
  @ApiPropertyOptional({
    description: 'The prompts used, such as large@1.0.0. Older runs have other forms.',
  })
  promptVersion?: string;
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
