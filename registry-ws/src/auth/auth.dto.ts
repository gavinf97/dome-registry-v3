import { ApiProperty } from '@nestjs/swagger';

export class ProviderDto {
  @ApiProperty({ example: 'orcid' }) id!: string;
  @ApiProperty({ example: 'ORCID' }) label!: string;
}
