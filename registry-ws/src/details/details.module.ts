import { Module, OnModuleInit } from '@nestjs/common';
import { currentDetails } from './definition';
import { DetailsController } from './details.controller';

@Module({ controllers: [DetailsController] })
export class DetailsModule implements OnModuleInit {
  /** A definition that is missing or wrong stops the service at boot. */
  onModuleInit(): void {
    currentDetails();
  }
}
