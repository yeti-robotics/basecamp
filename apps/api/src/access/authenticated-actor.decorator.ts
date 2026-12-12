import { createParamDecorator } from '@nestjs/common';
import { requireActor, type SessionActor } from './session.guard.js';

export type { SessionActor };

export const AuthenticatedActor = createParamDecorator<undefined, SessionActor>((_data, context) =>
  requireActor(context.switchToHttp().getRequest()),
);

export const AuthenticatedActorId = createParamDecorator<undefined, string>(
  (_data, context) => requireActor(context.switchToHttp().getRequest()).userId,
);
