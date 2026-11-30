import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiForbiddenResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Actor } from '../permissions/permissions';
import { RequiredActor } from '../seams';
import { AuditListing } from './audit-listing.service';
import { AdminAuditQueryDto, AdminSearchDto, AuditPageDto, SuspendDto } from './dto';
import { ObjectIdPipe } from './ids';
import { AccountsAdmin, PageOf, View } from './ports';
import { requireAdmin } from './require-admin';

@ApiTags('admin')
@ApiCookieAuth()
@ApiForbiddenResponse({ description: 'Admins only.' })
@Controller('admin')
export class AdminController {
  constructor(
    private readonly accounts: AccountsAdmin,
    private readonly audit: AuditListing,
  ) {}

  @Get('accounts')
  searchAccounts(
    @RequiredActor() actor: Actor,
    @Query() { q, skip, limit }: AdminSearchDto,
  ): Promise<PageOf<View>> {
    requireAdmin(actor, 'account.manage');
    return this.accounts.search(q, skip, limit);
  }

  @Patch('accounts/:id')
  setSuspended(
    @RequiredActor() actor: Actor,
    @Param('id', ObjectIdPipe) id: string,
    @Body() { suspended, reason }: SuspendDto,
  ): Promise<View> {
    requireAdmin(actor, 'account.manage');
    return this.accounts.setSuspended(actor, id, suspended, reason);
  }

  /** The full trail, newest first, with the state of each chain. */
  @Get('audit')
  @ApiOkResponse({ type: AuditPageDto })
  listAudit(
    @RequiredActor() actor: Actor,
    @Query() query: AdminAuditQueryDto,
  ): Promise<AuditPageDto> {
    requireAdmin(actor, 'audit.read');
    return this.audit.list(query);
  }
}
