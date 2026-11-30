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
export class StatsDto {
  @ApiProperty() entries!: number;
  @ApiProperty({ description: 'Number of journals with at least one entry.' }) journals!: number;
  @ApiProperty({ type: [YearCountDto] }) byYear!: YearCountDto[];
  @ApiProperty({ type: [ScoreCountDto] }) byScore!: ScoreCountDto[];
  @ApiProperty({ type: [SectionStatsDto] }) bySection!: SectionStatsDto[];
  @ApiProperty({ type: String, format: 'date-time' }) generated!: Date;
}
