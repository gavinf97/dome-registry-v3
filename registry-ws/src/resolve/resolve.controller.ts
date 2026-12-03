import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  NotFoundException,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Actor } from '../permissions/permissions';
import { IdentifierResolver, RequiredActor } from '../seams';
import { ResolveDto, ResolvedDto } from './dto';
import { DuplicatesService } from './duplicates.service';
import { parseIdentifier } from './identifiers';
import { LookupLimit } from './lookup-limit';

@ApiTags('entries')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller('resolve')
export class ResolveController {
  constructor(
    private readonly resolver: IdentifierResolver,
    private readonly duplicates: DuplicatesService,
    private readonly limit: LookupLimit,
  ) {}

  /** Looks up a paper in Europe PMC, then in Crossref. */
  @Post()
  @HttpCode(200)
  @ApiOkResponse({ type: ResolvedDto })
  @ApiBadRequestResponse({ description: 'The text is not an identifier we can read.' })
  @ApiNotFoundResponse({ description: 'No source knows this paper.' })
  @ApiServiceUnavailableResponse({ description: 'A source did not answer.' })
  @ApiTooManyRequestsResponse({ description: 'Too many lookups in one minute.' })
  @ApiUnauthorizedResponse({ description: 'Please sign in.' })
  async resolve(
    @RequiredActor() actor: Actor,
    @Body() { identifier }: ResolveDto,
  ): Promise<ResolvedDto> {
    if (actor.suspended) throw new ForbiddenException('This account is suspended.');
    if (!parseIdentifier(identifier))
      throw new BadRequestException(
        'We could not read that as a DOI, PMID, PMCID or web address, please check it and try again.',
      );
    this.limit.take(actor.accountId);
    const found = await this.resolver.resolve(identifier);
    if (!found)
      throw new NotFoundException(
        'We could not find this paper in Europe PMC or Crossref, so check the identifier or enter the details by hand.',
      );
    const { publication: full, journalId, journalStatus, openAccess, licence, fullText } = found;
    // Author iDs are stored with the entry and are not part of this answer.
    const publication = { ...full };
    delete publication.authorOrcids;
    return {
      publication,
      ...(journalId ? { journalRef: { id: journalId, name: publication.journal } } : {}),
      journalStatus,
      openAccess,
      ...(licence ? { licence } : {}),
      fullText,
      duplicates: await this.duplicates.find(found.normalised, actor.accountId),
    };
  }
}
