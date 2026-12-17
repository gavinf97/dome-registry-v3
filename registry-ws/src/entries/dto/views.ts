import type { DuplicateRelation } from '../../permissions/claims';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DETAILS_SCHEMA } from '../../details/dto';
import type { Details } from '../../details/types';
import { FLAG_KINDS, REVISION_STATES } from '../../models';
import type { AnswerSource, FlagKind, RevisionState } from '../../models';
import { AUTHORSHIPS } from '../authorship';
import type { Authorship } from '../authorship';
import type { DomeContent, DomeSection } from '../../scoring/fields';

export const PUBLIC_STATUSES = ['draft', 'submitted', 'published', 'rejected', 'removed'] as const;
export type PublicStatus = (typeof PUBLIC_STATUSES)[number];
/** A revision as the interface shows it. An old row that says otherwise is a draft. */
export type WireState = Exclude<RevisionState, 'changes_requested'>;
export const WIRE_STATES = REVISION_STATES.filter((s): s is WireState => s !== 'changes_requested');

export const ANSWER_SOURCES: readonly AnswerSource[] = [
  'manual',
  'copilot',
  'agent_skill',
  'curator',
  'v1_import',
  'wizard',
];

export class PersonDto {
  @ApiProperty() id!: string;
  @ApiProperty({ description: 'The public name, or "A registered user".' }) name!: string;
  @ApiPropertyOptional() orcid?: string;
}

export class JournalRefDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
}

export class PublicationDto {
  @ApiProperty() title!: string;
  @ApiProperty() authors!: string;
  @ApiProperty() journal!: string;
  @ApiProperty() year!: string;
  @ApiProperty() doi!: string;
  @ApiProperty() pmid!: string;
  @ApiProperty() pmcid!: string;
  @ApiProperty({ type: [String] }) tags!: string[];
}

export class SectionScoreDto {
  @ApiProperty() done!: number;
  @ApiProperty() skip!: number;
}

export class ScoreDto {
  @ApiProperty() version!: number;
  @ApiProperty() total!: number;
  @ApiProperty({ example: 21 }) max!: number;
  @ApiProperty({
    type: 'object',
    additionalProperties: { $ref: '#/components/schemas/SectionScoreDto' },
  })
  sections!: Record<DomeSection, SectionScoreDto>;
}

export class AnswerDto {
  @ApiProperty({ enum: ANSWER_SOURCES }) source!: AnswerSource;
  @ApiProperty() accepted!: boolean;
  @ApiPropertyOptional() model?: string;
  @ApiPropertyOptional({ description: 'Where an own model was called.' }) host?: string;
  @ApiPropertyOptional() promptVersion?: string;
  @ApiPropertyOptional() quote?: string;
  @ApiPropertyOptional() page?: number;
  @ApiPropertyOptional() quoteVerified?: boolean;
  @ApiPropertyOptional() edited?: boolean;
}

export class RemovalDto {
  @ApiProperty({ type: String, format: 'date-time' }) at!: Date;
  @ApiProperty() reason!: string;
  @ApiProperty({ example: 'admin' }) role!: string;
  @ApiPropertyOptional({ type: PersonDto }) by?: PersonDto;
}

export class FlagDto extends RemovalDto {
  @ApiProperty({ enum: FLAG_KINDS }) kind!: FlagKind;
}

export class TombstoneDto {
  @ApiProperty() id!: string;
  @ApiPropertyOptional({
    type: PublicationDto,
    description: 'Missing when a purged entry kept none, or its last version is hidden.',
  })
  publication?: PublicationDto;
  @ApiProperty({ type: RemovalDto }) removed!: RemovalDto;
}

export class EntrySummaryDto {
  @ApiProperty({ description: 'The short id used in addresses and citations.' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() authors!: string;
  @ApiProperty() journal!: string;
  @ApiPropertyOptional({ type: JournalRefDto }) journalRef?: JournalRefDto;
  @ApiProperty() year!: string;
  @ApiProperty() doi!: string;
  @ApiPropertyOptional({ description: 'Only for a DOI that can be followed.' })
  doiUrl?: string;
  @ApiProperty({ type: ScoreDto }) score!: ScoreDto;
  @ApiProperty({ type: Boolean, nullable: true }) isAiGenerated!: boolean | null;
  @ApiProperty({
    enum: AUTHORSHIPS,
    description:
      'AI assisted when a tool drafted any answer or detail. An import with no record counts as human for GigaScience and GigaByte, and as AI assisted otherwise.',
  })
  authorship!: Authorship;
  @ApiPropertyOptional({ type: FlagDto, description: 'A notice. The answers stay public.' })
  flag?: FlagDto;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) publishedAt!: Date | null;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: Date;
  @ApiProperty({ description: 'The published version number. 0 before the first one.' })
  version!: number;
  @ApiPropertyOptional({
    enum: ['answers'],
    description: 'Only in a search, when the title, authors and journal do not hold all the words.',
  })
  matchedIn?: 'answers';
}

export class VersionSummaryDto {
  @ApiProperty() version!: number;
  @ApiProperty({ type: String, format: 'date-time' }) publishedAt!: Date;
  @ApiPropertyOptional({ type: PersonDto }) by?: PersonDto;
  @ApiProperty() changeNote!: string;
  @ApiProperty({ type: ScoreDto }) score!: ScoreDto;
  @ApiProperty() schemaVersion!: string;
  @ApiProperty() hidden!: boolean;
  @ApiPropertyOptional() hiddenReason?: string;
}

const CONTENT_SCHEMA = {
  type: 'object',
  description: 'The 21 answers, by section and field.',
  additionalProperties: { type: 'object', additionalProperties: { type: 'string' } },
} as const;
const PROVENANCE_SCHEMA = {
  type: 'object',
  description:
    'Where each answer came from, keyed by a path such as "dataset/provenance", or path#key.',
  additionalProperties: { $ref: '#/components/schemas/AnswerDto' },
} as const;
const CAN_SCHEMA = {
  type: 'object',
  description: 'What the caller may do with this entry.',
  additionalProperties: { type: 'boolean' },
} as const;

export class EntryDetailDto extends EntrySummaryDto {
  @ApiProperty({ enum: PUBLIC_STATUSES }) status!: PublicStatus;
  @ApiProperty({ type: PublicationDto }) publication!: PublicationDto;
  @ApiProperty(CONTENT_SCHEMA) content!: DomeContent;
  @ApiProperty({ type: [String], description: 'Paths that the score does not count.' })
  unreported!: string[];
  @ApiProperty(DETAILS_SCHEMA) details!: Details;
  @ApiProperty({ example: '0.1.0' }) detailsVersion!: string;
  @ApiProperty(PROVENANCE_SCHEMA) provenance!: Record<string, AnswerDto>;
  @ApiProperty({ type: [VersionSummaryDto] }) versions!: VersionSummaryDto[];
  @ApiProperty() schemaVersion!: string;
  @ApiPropertyOptional({ type: PersonDto }) owner?: PersonDto;
  @ApiProperty() importedFromV1!: boolean;
  @ApiProperty(CAN_SCHEMA) can!: Record<string, boolean>;
}

export class DuplicateDto {
  @ApiProperty() id!: string;
  @ApiProperty() title!: string;
  @ApiProperty({
    enum: ['own', 'claimable', 'other'],
    description:
      'own: the caller owns it and can edit it. claimable: the caller can claim it now. other: the caller can ask an admin to take it over.',
  })
  relation!: DuplicateRelation;
}

export class ProblemDto {
  @ApiProperty({ example: 'publication/title' }) path!: string;
  @ApiProperty() message!: string;
}

export class MessageDto {
  @ApiProperty() id!: string;
  @ApiProperty({ type: String, format: 'date-time' }) at!: Date;
  @ApiProperty({ type: PersonDto }) from!: PersonDto;
  @ApiProperty({ enum: ['reviewers', 'owner'] }) audience!: 'reviewers' | 'owner';
  @ApiProperty() text!: string;
}

export class ReturnedDto {
  @ApiProperty({ type: String, format: 'date-time' }) at!: Date;
  @ApiProperty({ type: PersonDto }) from!: PersonDto;
  @ApiProperty() text!: string;
}

export class WorkingCopyDto {
  @ApiProperty() id!: string;
  @ApiProperty({ description: 'Send this back with the next change.' }) rev!: number;
  @ApiProperty({ enum: WIRE_STATES }) state!: WireState;
  @ApiProperty({ type: PublicationDto }) publication!: PublicationDto;
  @ApiProperty(CONTENT_SCHEMA) content!: DomeContent;
  @ApiProperty(DETAILS_SCHEMA) details!: Details;
  @ApiProperty({ example: '0.1.0' }) detailsVersion!: string;
  @ApiProperty(PROVENANCE_SCHEMA) provenance!: Record<string, AnswerDto>;
  @ApiProperty({ type: ScoreDto }) score!: ScoreDto;
  @ApiProperty() changeNote!: string;
  @ApiPropertyOptional({ type: JournalRefDto }) journalRef?: JournalRefDto;
  @ApiProperty({ enum: ['identifier', 'admin', 'import', 'none'] }) journalSource!: string;
  @ApiProperty({ type: [DuplicateDto] }) duplicates!: DuplicateDto[];
  @ApiPropertyOptional() publishedVersion?: number;
  @ApiProperty({ type: [ProblemDto] }) problems!: ProblemDto[];
  @ApiProperty(CAN_SCHEMA) can!: Record<string, boolean>;
  @ApiProperty({ type: [MessageDto] }) messages!: MessageDto[];
  @ApiPropertyOptional({ type: ReturnedDto, description: 'A reviewer sent it back to draft.' })
  returned?: ReturnedDto;
}

export class TrailEventDto {
  @ApiProperty() seq!: number;
  @ApiProperty({ type: String, format: 'date-time' }) at!: Date;
  @ApiProperty({ type: PersonDto, nullable: true }) actor!: PersonDto | null;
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

export class TrailDto {
  @ApiProperty({ type: [TrailEventDto] }) events!: TrailEventDto[];
  @ApiProperty({ description: 'False when the stored trail has been changed.' }) intact!: boolean;
}

export class ObservatoryPaperDto {
  @ApiProperty() url!: string;
  @ApiProperty({ enum: ['positive', 'negative', 'undetermined'] })
  classification!: 'positive' | 'negative' | 'undetermined';
  @ApiPropertyOptional() domain?: string;
  @ApiProperty({ type: [String] }) fields!: string[];
  @ApiProperty({ type: [String] }) topics!: string[];
  @ApiProperty({ type: [String] }) learning!: string[];
  @ApiProperty({ type: [String] }) modelFamilies!: string[];
  @ApiProperty({ type: [String] }) modelTypes!: string[];
  @ApiProperty({ type: [String] }) modelUse!: string[];
}

export class ObservatoryDto {
  @ApiProperty({ type: ObservatoryPaperDto, nullable: true })
  paper!: ObservatoryPaperDto | null;
}

export class FieldDiffDto {
  @ApiProperty({ example: 'dataset/provenance' }) path!: string;
  @ApiProperty() before!: string;
  @ApiProperty() after!: string;
  @ApiProperty() changed!: boolean;
}

export class CompareDto {
  @ApiProperty({ type: VersionSummaryDto }) from!: VersionSummaryDto;
  @ApiProperty({ type: VersionSummaryDto }) to!: VersionSummaryDto;
  @ApiProperty({ type: [FieldDiffDto] }) fields!: FieldDiffDto[];
}

export class JournalFacetDto extends JournalRefDto {
  @ApiProperty() count!: number;
}
export class YearFacetDto {
  @ApiProperty() year!: string;
  @ApiProperty() count!: number;
}
export class YearRangeDto {
  @ApiProperty({ example: '2004' }) from!: string;
  @ApiProperty({ example: '2026' }) to!: string;
}
export class AuthorshipFacetDto {
  @ApiProperty() ai!: number;
  @ApiProperty() human!: number;
}
export class FacetsDto {
  @ApiProperty({ type: [JournalFacetDto] }) journals!: JournalFacetDto[];
  @ApiProperty({ type: [YearFacetDto], description: 'Counted without the year filter.' })
  years!: YearFacetDto[];
  @ApiProperty({ type: AuthorshipFacetDto, description: 'Counted without its own filter.' })
  authorship!: AuthorshipFacetDto;
  @ApiProperty({
    type: YearRangeDto,
    nullable: true,
    description: 'The oldest and newest year of all published entries, whatever the search.',
  })
  yearRange!: YearRangeDto | null;
}
export class SearchInfoDto {
  @ApiProperty({ type: [String], example: ['AlphaFold2'] }) also!: string[];
}
export class EntryPageDto {
  @ApiProperty({ type: [EntrySummaryDto] }) items!: EntrySummaryDto[];
  @ApiProperty() total!: number;
  @ApiProperty() skip!: number;
  @ApiProperty() limit!: number;
  @ApiProperty({ type: FacetsDto }) facets!: FacetsDto;
  @ApiPropertyOptional({
    type: SearchInfoDto,
    description: 'Other spellings that were searched too.',
  })
  search?: SearchInfoDto;
}

export class MyEntryDto extends EntrySummaryDto {
  @ApiProperty({ enum: PUBLIC_STATUSES }) status!: PublicStatus;
  @ApiProperty() rev!: number;
  @ApiProperty({ example: true }) owned!: true;
}
export class MyEntryPageDto {
  @ApiProperty({ type: [MyEntryDto] }) items!: MyEntryDto[];
  @ApiProperty() total!: number;
  @ApiProperty() skip!: number;
  @ApiProperty() limit!: number;
}

export class EntryDetailsDto {
  @ApiProperty() entry!: string;
  @ApiProperty() version!: number;
  @ApiProperty({ example: '0.1.0' }) detailsVersion!: string;
  @ApiProperty(DETAILS_SCHEMA) details!: Details;
}
