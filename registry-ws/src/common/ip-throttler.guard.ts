import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { createHash } from 'node:crypto';

/**
 * One bucket per client address and throttler. The stock guard also keys on the handler, which
 * gives every endpoint its own allowance. Pattern from the DOME Observatory.
 */
@Injectable()
export class IpThrottlerGuard extends ThrottlerGuard {
  protected generateKey(_context: ExecutionContext, suffix: string, name: string): string {
    return createHash('sha256').update(`${name}-${suffix}`).digest('hex');
  }
}
