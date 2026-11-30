import { Module } from '@nestjs/common';
import { BrowserSessionGuard, CopilotController } from './copilot.controller';
import { CopilotService } from './copilot.service';
import { SpendService } from './spend.service';
import { PdfUploadInterceptor } from './upload';
import { CopilotClient } from './upstream';

/** Open full text works when an IdentifierResolver is provided by a global module. */
@Module({
  controllers: [CopilotController],
  providers: [
    BrowserSessionGuard,
    CopilotClient,
    CopilotService,
    PdfUploadInterceptor,
    SpendService,
  ],
})
export class CopilotModule {}
