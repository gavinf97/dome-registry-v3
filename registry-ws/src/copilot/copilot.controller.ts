import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  Injectable,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiConsumes,
  ApiCookieAuth,
  ApiHeader,
  ApiOkResponse,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import type { Actor } from '../permissions/permissions';
import { RequiredActor } from '../seams';
import { CopilotOptionsDto, RunCopilotDto } from './copilot.dto';
import { CopilotService } from './copilot.service';
import { PdfUploadInterceptor, takeModelKey } from './upload';
import type { StoredPdf, UploadRequest } from './upload';

/** Copilot needs a signed-in person in a browser. An API token is refused. Runs before any upload. */
@Injectable()
export class BrowserSessionGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<UploadRequest>();
    req.modelKey = takeModelKey(req);
    const { actor } = req;
    if (!actor) throw new UnauthorizedException('Please sign in.');
    if (actor.viaToken || actor.suspended)
      throw new ForbiddenException('Copilot needs a signed-in browser session.');
    return true;
  }
}

@ApiTags('Copilot')
@ApiCookieAuth()
@UseGuards(BrowserSessionGuard)
@Controller('copilot')
export class CopilotController {
  constructor(private readonly copilot: CopilotService) {}

  @Get('options')
  @ApiOkResponse({ type: CopilotOptionsDto })
  options(@RequiredActor() actor: Actor): Promise<CopilotOptionsDto> {
    return this.copilot.options(actor);
  }

  @Post('runs')
  @UseInterceptors(PdfUploadInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiHeader({ name: 'X-Model-Key', required: false, description: 'Your own key. Never stored.' })
  @ApiProduces('application/x-ndjson')
  @ApiOkResponse({ description: 'One JSON event on each line. See contracts/copilot-events.md.' })
  async run(
    @RequiredActor() actor: Actor,
    @Body() dto: RunCopilotDto,
    @UploadedFiles() files: StoredPdf[] | undefined,
    @Req() req: UploadRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.copilot.run(actor, dto, files ?? [], req.modelKey, res);
  }
}
