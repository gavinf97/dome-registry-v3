import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { IpThrottlerGuard } from './common/ip-throttler.guard';
import { ConfigModule } from './config/config.module';
import { APP_CONFIG, AppConfig } from './config/configuration';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { AccountsModule } from './accounts/accounts.module';
import { AdminModule } from './admin/admin.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BindingsModule } from './bindings.module';
import { CopilotModule } from './copilot/copilot.module';
import { DetailsModule } from './details/details.module';
import { EntriesModule } from './entries/entries.module';
import { JournalsModule } from './journals/journals.module';
import { LegacyModule } from './legacy/legacy.module';
import { MailModule } from './mail/mail.module';
import { ResolveModule } from './resolve/resolve.module';
import { ReviewModule } from './review/review.module';
import { StatsModule } from './stats/stats.module';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    ThrottlerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => [{ ttl: 60_000, limit: config.rateLimitPerMinute }],
    }),
    HealthModule,
    AuditModule,
    AccountsModule,
    AuthModule,
    JournalsModule,
    ResolveModule,
    MailModule,
    DetailsModule,
    EntriesModule,
    StatsModule,
    LegacyModule,
    BindingsModule,
    ReviewModule,
    AdminModule,
    CopilotModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: IpThrottlerGuard }],
})
export class AppModule {}
