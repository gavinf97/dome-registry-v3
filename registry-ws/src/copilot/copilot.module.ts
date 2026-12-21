import { Module } from '@nestjs/common';
import { BrowserSessionGuard, CopilotController } from './copilot.controller';
import { CopilotService } from './copilot.service';
import { CopilotModesController } from './modes.controller';
import { SpendService } from './spend.service';
import { PdfUploadInterceptor } from './upload';
import { CopilotClient } from './upstream';

/** Open full text works when an IdentifierResolver is provided by a global module. */
@Module({
  controllers: [CopilotController, CopilotModesController],
  providers: [
    BrowserSessionGuard,
    CopilotClient,
    CopilotService,
    PdfUploadInterceptor,
    SpendService,
  ],
})
export class CopilotModule {}
