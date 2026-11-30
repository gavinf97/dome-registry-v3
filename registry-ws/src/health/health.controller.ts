import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Connection, ConnectionStates } from 'mongoose';
import { APP_CONFIG } from '../config/configuration';
import type { AppConfig } from '../config/configuration';

class HealthDto {
  @ApiProperty({ example: 'ok' }) status!: string;
}
class ReadyDto extends HealthDto {
  @ApiProperty({ example: 'dome_registry_v3_dev' }) database!: string;
  @ApiProperty({ example: '1.0.0' }) schemaVersion!: string;
}

@ApiTags('health')
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Says the process is up. Does not touch the database. */
  @Get()
  @ApiOkResponse({ type: HealthDto })
  live(): HealthDto {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiOkResponse({ type: ReadyDto })
  async ready(): Promise<ReadyDto> {
    try {
      if (this.connection.readyState !== ConnectionStates.connected)
        throw new Error('not connected');
      await this.connection.db?.command({ ping: 1 });
    } catch {
      throw new ServiceUnavailableException('The database is not available.');
    }
    return { status: 'ready', database: this.config.mongo.db, schemaVersion: '1.0.0' };
  }
}
