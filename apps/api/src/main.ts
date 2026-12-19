import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureTrustedProxy, dashboardSecurity } from './configure-http.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  const config = app.get(ConfigService);
  configureTrustedProxy(app, config);
  app.use(dashboardSecurity(config.getOrThrow<string>('BETTER_AUTH_URL')));
  app.enableShutdownHooks();
  await app.listen(config.get<number>('PORT', 8000));
}
bootstrap();
