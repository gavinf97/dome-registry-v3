import { Global, Module } from '@nestjs/common';
import { AuditLog } from '../seams';
import { AuditService } from './audit.service';

/** Global, because every feature that changes something writes to the trail. */
@Global()
@Module({
  providers: [AuditService, { provide: AuditLog, useExisting: AuditService }],
  exports: [AuditLog],
})
export class AuditModule {}
