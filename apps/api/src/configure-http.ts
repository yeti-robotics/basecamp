import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

export function configureTrustedProxy(app: NestExpressApplication, config: ConfigService): void {
  const trustedProxy = config.get<string>('ATTENDANCE_TRUSTED_PROXY');
  if (trustedProxy) app.getHttpAdapter().getInstance().set('trust proxy', trustedProxy);
  else if (process.env.NODE_ENV === 'production') {
    Logger.warn(
      'Authentication and display login limits use the direct peer IP. Clients behind a proxy may share a limit.',
      'HTTP',
    );
  }
}

export function dashboardSecurity(dashboardUrl: string) {
  const origin = new URL(dashboardUrl).origin;
  return (req: Request, res: Response, next: NextFunction) => {
    // Better Auth reads headers directly. Always replace any caller-supplied
    // value with the address resolved by Express using its trusted proxy chain.
    req.headers['x-basecamp-client-ip'] = req.ip ?? req.socket.remoteAddress;
    // Next rewrites can forward the upstream response without dashboard headers.
    res.set({
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "frame-ancestors 'none'",
      'Referrer-Policy': 'same-origin',
    });
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    // Next server actions forward JSON internally without browser origin metadata.
    const source = req.headers.origin;
    const site = req.headers['sec-fetch-site'];
    if (source === origin || (source === undefined && !site && req.is('application/json'))) {
      return next();
    }
    return res.status(403).json({ message: 'Invalid request origin' });
  };
}
