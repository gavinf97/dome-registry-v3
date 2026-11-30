import { ForbiddenException } from '@nestjs/common';
import { Action, Actor, can } from '../permissions/permissions';

/** Asked before anything is looked up, so the answer never shows whether a record exists. */
export function requireAdmin(actor: Actor, action: Action): void {
  if (!can(actor, action)) throw new ForbiddenException('Only a DOME admin can do this.');
}
