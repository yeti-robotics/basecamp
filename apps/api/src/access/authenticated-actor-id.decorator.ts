import { createParamDecorator, UnauthorizedException } from '@nestjs/common';
import type { AuthenticatedRequest } from './session.guard.js';

export const AuthenticatedActorId = createParamDecorator<undefined, string>((_data, context) => {
  const { authUserId } = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!authUserId) throw new UnauthorizedException();
  return authUserId;
});
