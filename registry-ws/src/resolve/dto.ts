import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import type { DuplicateRelation } from '../permissions/claims';

export class ResolveDto {
  @ApiProperty({
    maxLength: 2000,
    example: '10.1038/s41592-021-01205-4',
    description: 'A DOI, PMID, PMCID, or the web address of a paper.',
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Please give a DOI, PMID, PMCID or web address.' })
  @MaxLength(2000)
  identifier!: string;
}

export class ResolvedPublicationDto {
  @ApiProperty() title!: string;
  @ApiProperty() authors!: string;
  @ApiProperty() journal!: string;
  @ApiProperty() year!: string;
  @ApiProperty() doi!: string;
  @ApiProperty() pmid!: string;
  @ApiProperty() pmcid!: string;
  @ApiProperty({ type: [String] }) tags!: string[];
}

export class ResolvedJournalDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
}

export class DuplicateDto {
  @ApiProperty({ description: 'The short id of the entry.' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty({
    enum: ['own', 'claimable', 'other'],
    description:
      'own: the caller owns it and can edit it. claimable: the caller can claim it now. other: the caller can ask an admin to take it over.',
  })
  relation!: DuplicateRelation;
}

export class ResolvedDto {
  @ApiProperty({ type: ResolvedPublicationDto }) publication!: ResolvedPublicationDto;
  @ApiPropertyOptional({ type: ResolvedJournalDto }) journalRef?: ResolvedJournalDto;
  @ApiProperty({ enum: ['resolved', 'preprint', 'unlisted', 'none'] })
  journalStatus!: 'resolved' | 'preprint' | 'unlisted' | 'none';
  @ApiProperty() openAccess!: boolean;
  @ApiPropertyOptional() licence?: string;
  @ApiProperty({ description: 'True when Europe PMC holds open full text.' }) fullText!: boolean;
  @ApiProperty({ type: [DuplicateDto] }) duplicates!: DuplicateDto[];
}
