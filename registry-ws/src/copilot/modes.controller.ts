import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CopilotModesDto } from './copilot.dto';
import { CopilotClient } from './upstream';

/**
 * The ways Copilot drafts, with the version of the prompts of each, for the About pages. It needs no
 * sign-in, so it is apart from CopilotController and its guard. It reads the health that the client
 * keeps for ten seconds, so a visitor cannot make it call Copilot more often.
 */
@ApiTags('Copilot')
@Controller('copilot')
export class CopilotModesController {
  constructor(private readonly client: CopilotClient) {}

  @Get('modes')
  @ApiOkResponse({ type: CopilotModesDto })
  async modes(): Promise<CopilotModesDto> {
    const health = await this.client.health();
    return {
      modes: (health?.modes ?? []).map(({ id, label, version }) => ({ id, label, version })),
    };
  }
}
