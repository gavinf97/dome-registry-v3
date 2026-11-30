import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppModule } from './app.module';
import { canonicalJson } from './common/signing';
import { buildOpenApi, setupApp } from './setup';

/** Writes contracts/openapi.json. Run with any valid settings. The database is not contacted. */
async function main(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
  setupApp(app);
  const doc = JSON.parse(canonicalJson(buildOpenApi(app))) as object;
  writeFileSync(
    join(__dirname, '../../contracts/openapi.json'),
    JSON.stringify(doc, null, 2) + '\n',
  );
  process.exit(0);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : 'Failed');
  process.exit(1);
});
