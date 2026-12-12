import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureTrustedProxy } from './configure-http.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  configureTrustedProxy(app, app.get(ConfigService));
  app.enableShutdownHooks();
  await app.listen(app.get(ConfigService).get<number>('PORT', 8000));
}
bootstrap();
