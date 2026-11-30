import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { AuthController } from './auth.controller';
import { AuthMiddleware } from './auth.middleware';
import { LoginService } from './login.service';
import { OidcService } from './oidc.service';
import { SessionsService } from './sessions.service';

/** Importing this module turns on the actor and the CSRF check for every route in the service. */
@Module({
  imports: [AccountsModule],
  controllers: [AuthController],
  providers: [LoginService, OidcService, SessionsService],
  exports: [SessionsService],
})
export class AuthModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(AuthMiddleware).forRoutes('{*path}');
  }
}
