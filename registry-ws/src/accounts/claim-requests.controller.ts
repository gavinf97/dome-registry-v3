import { Body, Controller, Get, Header, Post, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../permissions/permissions';
import { RequiredActor } from '../seams';
import { ClaimRequestsService } from './claim-requests.service';
import { CreateClaimRequestDto, MyClaimRequestDto } from './dto';
import { PersonGuard } from './person.guard';

/** A person asks an admin for an entry they cannot claim at once. Decision 0009. */
@ApiTags('account')
@ApiCookieAuth('registry_session')
@UseGuards(PersonGuard)
@Controller('account/claims/requests')
export class ClaimRequestsController {
  constructor(private readonly requests: ClaimRequestsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [MyClaimRequestDto] })
  mine(@RequiredActor() actor: Actor): Promise<MyClaimRequestDto[]> {
    return this.requests.listMine(actor);
  }

  /** 404 for an entry that is not released, 409 for a second open request or one you can claim. */
  @Post()
  @ApiCreatedResponse({ type: MyClaimRequestDto })
  create(
    @RequiredActor() actor: Actor,
    @Body() body: CreateClaimRequestDto,
  ): Promise<MyClaimRequestDto> {
    return this.requests.create(actor, body);
  }
}
