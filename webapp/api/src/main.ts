import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { AppConfig } from './config/app-config';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(AppConfig);

  // Behind nginx: trust X-Forwarded-* so req.secure and req.ip reflect the real client (HTTPS cookies, login throttling).
  app.set('trust proxy', 1);
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: false } }));
  app.enableCors({ origin: config.webUrl, credentials: true });
  // Robot payloads hold a full day of sales.
  app.useBodyParser('json', { limit: '5mb' });
  app.enableShutdownHooks();

  await app.listen(config.port, config.host);
  Logger.log(`Point Prod API on http://${config.host}:${config.port}/api`, 'Bootstrap');
}

bootstrap();
