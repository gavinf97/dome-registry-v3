import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  Allow,
  IsBoolean,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { LIMITS } from '../schema-document/limits';

/** Where a value came from. The same for an answer and for a detail. */
export class OriginDto {
  @ApiPropertyOptional({ enum: ['manual', 'copilot', 'agent_skill'] })
  @IsOptional()
  @IsIn(['manual', 'copilot', 'agent_skill'])
  source?: 'manual' | 'copilot' | 'agent_skill';

  @ApiPropertyOptional({ description: 'True when a person has checked a drafted value.' })
  @IsOptional()
  @IsBoolean()
  accepted?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId()
  runId?: string;

  @ApiPropertyOptional({ maxLength: LIMITS.quote })
  @IsOptional()
  @IsString()
  @MaxLength(LIMITS.quote)
  quote?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  page?: number;

  @ApiPropertyOptional({ description: 'The proof that came with a Copilot value.' })
  @IsOptional()
  @IsString()
  @MaxLength(66)
  proof?: string;
}

/** The path, the key and the value are checked against the definition, which gives `problems`. */
export class DetailInputDto extends OriginDto {
  @ApiProperty({ example: 'dataset/availability', maxLength: 100 })
  @IsString()
  @MaxLength(100)
  path!: string;

  @ApiProperty({ example: 'links', maxLength: 60 })
  @IsString()
  @MaxLength(60)
  key!: string;

  @ApiProperty({
    description: 'Typed as in GET /details/schema. Null clears the detail.',
    nullable: true,
    oneOf: [{ type: 'string' }, { type: 'integer' }, { type: 'array', items: { type: 'string' } }],
  })
  @Allow()
  value!: unknown;
}

/** The most details one request may carry. More than the definition holds. */
export const MAX_DETAIL_INPUTS = 100;

export const DETAILS_SCHEMA = {
  type: 'object',
  description: 'The filled details, by path and then by key.',
  additionalProperties: { type: 'object', additionalProperties: true },
} as const;
