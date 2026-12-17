import { Global, Module } from '@nestjs/common';
import { IdentifierResolver } from '../seams';
import { Crossref } from './crossref';
import { DuplicatesService } from './duplicates.service';
import { EuropePmc } from './europe-pmc';
import { HttpClient } from './http-client';
import { LookupLimit } from './lookup-limit';
import { Observatory } from './observatory';
import { ResolveController } from './resolve.controller';
import { ResolverService } from './resolver.service';

/** Needs JournalsModule, which is global. */
@Global()
@Module({
  controllers: [ResolveController],
  providers: [
    Crossref,
    DuplicatesService,
    EuropePmc,
    HttpClient,
    LookupLimit,
    Observatory,
    { provide: IdentifierResolver, useClass: ResolverService },
  ],
  exports: [IdentifierResolver, Observatory],
})
export class ResolveModule {}
