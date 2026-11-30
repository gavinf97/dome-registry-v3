import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { ActorRequest } from '../seams';

/** Account pages are for a person with a session. An API token cannot open them. */
@Injectable()
export class PersonGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { actor } = context.switchToHttp().getRequest<ActorRequest>();
    if (!actor || actor.suspended) throw new UnauthorizedException('Please sign in.');
    if (actor.viaToken)
      throw new ForbiddenException('An API token can only read and edit your own drafts.');
    return true;
  }
}
