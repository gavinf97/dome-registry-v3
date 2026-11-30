import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { MongoUnavailableFilter } from './common/mongo-unavailable.filter';
import { refuseOddShapes } from './common/request-shape';

/** Shared by main.ts and the tests, so tests run with the real pipes and filters. */
export function setupApp(app: NestExpressApplication): void {
  app.setGlobalPrefix('api');
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '1mb' });
  app.use(refuseOddShapes);
  app.useGlobalPipes(
    new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }),
  );
  app.useGlobalFilters(new MongoUnavailableFilter());
  app.enableShutdownHooks();
}

export function buildOpenApi(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('DOME Registry API')
    .setDescription(
      'Reports on machine learning methods in biology, written against DOME schema v1.0.0.',
    )
    .setVersion('3.0.0-alpha')
    .setLicense('CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/')
    .addCookieAuth('registry_session')
    .addBearerAuth()
    .build();
  return SwaggerModule.createDocument(app, config);
}
