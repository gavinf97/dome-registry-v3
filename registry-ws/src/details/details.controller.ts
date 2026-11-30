import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { currentDetails } from './definition';
import type { DetailsSchema } from './types';

@ApiTags('details')
@Controller('details')
export class DetailsController {
  @Get('schema')
  @ApiOkResponse({ description: 'The current definition of the optional details.' })
  schema(): DetailsSchema {
    return currentDetails().schema;
  }
}
