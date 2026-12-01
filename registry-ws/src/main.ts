import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { APP_CONFIG, AppConfig } from './config/configuration';
import { buildOpenApi, setupApp } from './setup';
import { PublicIndex } from './entries/public-index';
import { StatsService } from './stats/stats.service';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { abortOnError: false });
  const config = app.get<AppConfig>(APP_CONFIG);
  setupApp(app);
  SwaggerModule.setup('api/docs', app, buildOpenApi(app), { jsonDocumentUrl: 'api/docs-json' });
  await app.listen(config.port, '0.0.0.0');
  new Logger('Bootstrap').log(`Listening on port ${config.port}`);
  // The lists and the figures are held in memory, so read them before the first visitor asks.
  void app.get(PublicIndex, { strict: false }).start();
  app.get(StatsService).refreshInBackground();
}

bootstrap().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : 'Start failed');
  process.exit(1);
});
