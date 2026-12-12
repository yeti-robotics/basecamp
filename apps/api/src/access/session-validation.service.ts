import type { IncomingHttpHeaders } from 'node:http';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import { AUTH } from '../auth/auth.module.js';
import type { Auth } from '../auth.js';
import { AccessService } from './access.service.js';

@Injectable()
export class SessionValidationService {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    private readonly access: AccessService,
  ) {}

  async requireSession(
    headers: IncomingHttpHeaders,
  ): Promise<{ userId: string; impersonatedBy: string | null }> {
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(headers) });
    if (!session || (await this.access.isSuspended(session.user.id))) {
      throw new UnauthorizedException();
    }
    const impersonatedBy =
      'impersonatedBy' in session.session && typeof session.session.impersonatedBy === 'string'
        ? session.session.impersonatedBy
        : null;
    return { userId: session.user.id, impersonatedBy };
  }
}
