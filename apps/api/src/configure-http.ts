import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';

export function configureTrustedProxy(app: NestExpressApplication, config: ConfigService): void {
  const trustedProxy = config.get<string>('ATTENDANCE_TRUSTED_PROXY');
  if (trustedProxy) app.getHttpAdapter().getInstance().set('trust proxy', trustedProxy);
}
