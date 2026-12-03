import { Global, Logger, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Connection, Schema } from 'mongoose';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { ConfigModule } from '../config/config.module';
import * as m from '../models';

/** Every model, registered once. Other modules inject them by name. */
export const MODELS: { name: string; schema: Schema<any> }[] = [
  { name: m.ACCOUNT_MODEL, schema: m.accountSchema },
  { name: m.ENTRY_MODEL, schema: m.entrySchema },
  { name: m.REVISION_MODEL, schema: m.revisionSchema },
  { name: m.JOURNAL_MODEL, schema: m.journalSchema },
  { name: m.JOURNAL_GRANT_MODEL, schema: m.journalGrantSchema },
  { name: m.JOURNAL_REQUEST_MODEL, schema: m.journalRequestSchema },
  { name: m.SESSION_MODEL, schema: m.sessionSchema },
  { name: m.API_TOKEN_MODEL, schema: m.apiTokenSchema },
  { name: m.AUDIT_MODEL, schema: m.auditSchema },
  { name: m.NOTE_MODEL, schema: m.noteSchema },
  { name: m.MAIL_MODEL, schema: m.mailSchema },
  { name: m.COPILOT_RUN_MODEL, schema: m.copilotRunSchema },
  { name: m.COPILOT_ANSWERS_MODEL, schema: m.copilotAnswersSchema },
  { name: m.SPEND_DAY_MODEL, schema: m.spendDaySchema },
  { name: m.CLAIM_REQUEST_MODEL, schema: m.claimRequestSchema },
];

export const CONNECTION_OPTIONS = {
  directConnection: true,
  serverSelectionTimeoutMS: 5_000,
  maxPoolSize: 10,
  // A new connection costs several round trips, and answers travel far over the lab network.
  minPoolSize: 2,
  compressors: 'zlib',
  retryWrites: false,
  autoIndex: false,
  autoCreate: false,
} as const;

@Global()
@Module({
  imports: [
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        uri: config.mongo.uri,
        dbName: config.mongo.db,
        ...CONNECTION_OPTIONS,
        // The service must start and answer its health check while the database is away.
        lazyConnection: true,
        connectionFactory: (connection: Connection) => {
          connection.asPromise().catch(() => {
            new Logger('Database').error(
              'First connection failed. Trying again in the background.',
            );
          });
          return connection;
        },
      }),
    }),
    MongooseModule.forFeature(MODELS),
  ],
  exports: [MongooseModule],
})
export class DatabaseModule {}
