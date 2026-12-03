import { Global, Module } from '@nestjs/common';
import { People } from '../seams';
import { AccountStore } from './account.store';
import { AccountsAdminService } from './accounts-admin.service';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';
import { ClaimRequestsController } from './claim-requests.controller';
import { ClaimRequestsService } from './claim-requests.service';
import { ClaimsService } from './claims.service';
import { IdentitiesService } from './identities.service';
import { PeopleService } from './people.service';
import { TokensService } from './tokens.service';

/** Needs the AuditLog, Alerts, JournalDirectory and OwnershipTransfer seams from global modules. */
@Global()
@Module({
  controllers: [AccountsController, ClaimRequestsController],
  providers: [
    ClaimRequestsService,
    AccountStore,
    AccountsAdminService,
    AccountsService,
    ClaimsService,
    IdentitiesService,
    TokensService,
    { provide: People, useClass: PeopleService },
  ],
  exports: [
    People,
    ClaimRequestsService,
    AccountsAdminService,
    AccountStore,
    AccountsService,
    IdentitiesService,
    TokensService,
  ],
})
export class AccountsModule {}
