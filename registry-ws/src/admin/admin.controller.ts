import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Types } from 'mongoose';
import { AdminAccountDto, AdminLoginDto } from '../accounts/dto';
import type { Actor } from '../permissions/permissions';
import { RequiredActor } from '../seams';
import { AuditListing } from './audit-listing.service';
import {
  AdminAccountDetailDto,
  AdminAccountsQueryDto,
  AdminAuditQueryDto,
  AuditPageDto,
  OverviewDto,
  SuspendDto,
} from './dto';
import { ObjectIdPipe } from './ids';
import { OverviewService } from './overview.service';
import { AccountEntries, AccountsAdmin, GrantsAdmin, PageOf, View } from './ports';
import { requireAdmin } from './require-admin';

@ApiTags('admin')
@ApiCookieAuth()
@ApiForbiddenResponse({ description: 'Admins only.' })
@ApiExtraModels(AdminAccountDto, AdminLoginDto)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly accounts: AccountsAdmin,
    private readonly grants: GrantsAdmin,
    private readonly entries: AccountEntries,
    private readonly audit: AuditListing,
    private readonly overview: OverviewService,
  ) {}

  /** Counts, the latest events and the state of Copilot and mail. Kept for half a minute. */
  @Get('overview')
  @ApiOkResponse({ type: OverviewDto })
  getOverview(@RequiredActor() actor: Actor): Promise<OverviewDto> {
    requireAdmin(actor, 'account.manage');
    return this.overview.get();
  }

  @Get('accounts')
  searchAccounts(
    @RequiredActor() actor: Actor,
    @Query() { q, role, provider, suspended, sort, skip, limit }: AdminAccountsQueryDto,
  ): Promise<PageOf<View>> {
    requireAdmin(actor, 'account.manage');
    return this.accounts.search({ q, role, provider, suspended, sort, skip, limit });
  }

  @Get('accounts/:id')
  @ApiOkResponse({ type: AdminAccountDetailDto })
  async account(
    @RequiredActor() actor: Actor,
    @Param('id', ObjectIdPipe) id: string,
  ): Promise<AdminAccountDetailDto> {
    requireAdmin(actor, 'account.manage');
    const found = await this.accounts.detail(id);
    const accountId = new Types.ObjectId(id);
    const [grants, entries, activity] = await Promise.all([
      this.grants.listFor(actor, id),
      this.entries.ownedBy(accountId, { skip: 0, limit: 50 }),
      this.audit.recent(20, accountId),
    ]);
    return { ...found, grants, entries: entries.items, activity };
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
