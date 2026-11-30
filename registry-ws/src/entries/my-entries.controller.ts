import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import type { Actor } from '../permissions/permissions';
import { RequiredActor } from '../seams';
import { MyEntriesDto } from './dto/inputs';
import { MyEntryPageDto } from './dto/views';
import { MyEntries } from './my-entries';

@ApiTags('writing')
@Controller('my/entries')
export class MyEntriesController {
  constructor(private readonly mine: MyEntries) {}

  @Get()
  @ApiOkResponse({ type: MyEntryPageDto })
  @ApiUnauthorizedResponse()
  list(@RequiredActor() actor: Actor, @Query() query: MyEntriesDto): Promise<MyEntryPageDto> {
    return this.mine.list(actor, query);
  }
}
