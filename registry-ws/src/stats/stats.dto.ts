import { ApiProperty } from '@nestjs/swagger';

export class YearCountDto {
  @ApiProperty() year!: string;
  @ApiProperty() count!: number;
}
export class ScoreCountDto {
  @ApiProperty() score!: number;
  @ApiProperty() count!: number;
}
export class FieldShareDto {
  @ApiProperty() field!: string;
  @ApiProperty({ description: 'Share of entries that report this field, from 0 to 1.' })
  reportedShare!: number;
}
export class SectionStatsDto {
  @ApiProperty() section!: string;
  @ApiProperty({ description: 'Mean number of reported fields.' }) meanDone!: number;
  @ApiProperty({ type: [FieldShareDto] }) fields!: FieldShareDto[];
}
export class AuthorshipCountDto {
  @ApiProperty() ai!: number;
  @ApiProperty() human!: number;
}
export class AuthorshipYearDto extends AuthorshipCountDto {
  @ApiProperty() year!: string;
}
export class YearMeanDto {
  @ApiProperty() year!: string;
  @ApiProperty({ description: 'Mean number of reported fields, out of 21.' }) mean!: number;
  @ApiProperty() entries!: number;
}
export class TopJournalDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() entries!: number;
  @ApiProperty() meanScore!: number;
  @ApiProperty({ description: 'The journal asks for Registry entries when it publishes.' })
  usesRegistry!: boolean;
}
export class JournalStatsDto {
  @ApiProperty() entries!: number;
  @ApiProperty({ description: 'Mean number of reported fields, out of 21.' }) meanScore!: number;
  @ApiProperty({ type: AuthorshipCountDto }) authorship!: AuthorshipCountDto;
  @ApiProperty({ type: [AuthorshipYearDto] }) byYear!: AuthorshipYearDto[];
  @ApiProperty({ type: [SectionStatsDto] }) bySection!: SectionStatsDto[];
  @ApiProperty({ type: String, format: 'date-time' }) generated!: Date;
}
export class StatsDto {
  @ApiProperty() entries!: number;
  @ApiProperty({ description: 'Number of journals with at least one entry.' }) journals!: number;
  @ApiProperty({ type: [YearCountDto] }) byYear!: YearCountDto[];
  @ApiProperty({ type: [ScoreCountDto] }) byScore!: ScoreCountDto[];
  @ApiProperty({ type: [SectionStatsDto] }) bySection!: SectionStatsDto[];
  @ApiProperty({ description: 'Mean number of reported fields, out of 21.' }) meanScore!: number;
  @ApiProperty({ type: AuthorshipCountDto }) authorship!: AuthorshipCountDto;
  @ApiProperty({ type: [AuthorshipYearDto] }) authorshipByYear!: AuthorshipYearDto[];
  @ApiProperty({ type: [YearMeanDto] }) meanByYear!: YearMeanDto[];
  @ApiProperty({ type: [TopJournalDto], description: 'The 20 with most entries.' })
  topJournals!: TopJournalDto[];
  @ApiProperty({ type: String, format: 'date-time' }) generated!: Date;
}
