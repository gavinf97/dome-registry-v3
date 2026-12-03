import { Body, Controller, Get, Header, Param, Patch, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiForbiddenResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../permissions/permissions';
import { RequiredActor } from '../seams';
import { ClaimRequestDecisionDto, ClaimRequestsQueryDto } from './dto';
import { ObjectIdPipe } from './ids';
import { ClaimRequestsAdmin, View } from './ports';
import { requireAdmin } from './require-admin';

const REQUEST = { schema: { $ref: '#/components/schemas/ClaimRequestDto' } };

/** Requests to take over an entry. Approving uses the admin transfer. Decision 0009. */
@ApiTags('admin')
@ApiCookieAuth()
@ApiForbiddenResponse({ description: 'Admins only.' })
@Controller('admin/claim-requests')
export class AdminClaimsController {
  constructor(private readonly requests: ClaimRequestsAdmin) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ schema: { type: 'array', items: REQUEST.schema } })
  list(@RequiredActor() actor: Actor, @Query() query: ClaimRequestsQueryDto): Promise<View[]> {
    requireAdmin(actor, 'claim.review');
    return this.requests.list(actor, query);
  }

  @Patch(':id')
  @ApiOkResponse(REQUEST)
  decide(
    @RequiredActor() actor: Actor,
    @Param('id', ObjectIdPipe) id: string,
    @Body() { state, reason }: ClaimRequestDecisionDto,
  ): Promise<View> {
    requireAdmin(actor, 'claim.review');
    return this.requests.decide(actor, id, { state, ...(reason !== undefined ? { reason } : {}) });
  }
}
