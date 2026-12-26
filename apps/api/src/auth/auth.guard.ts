import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AccessTokenClaims, JwtTokenService } from './jwt-token.service';
import { authorizeAction, type AuthAction } from './rbac.policy';

export interface AuthenticatedRequest extends Request {
  user?: AccessTokenClaims;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject('FORMFLOW_JWT_SERVICE') private readonly jwtService: JwtTokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException({
        code: 'E_UNAUTHORIZED',
        message: 'Missing or invalid authorization header',
      });
    }

    const token = authHeader.slice('Bearer '.length).trim();
    try {
      req.user = await this.jwtService.verifyAccessToken(token);
      return true;
    } catch {
      throw new UnauthorizedException({
        code: 'E_TOKEN_INVALID',
        message: 'Access token is invalid or expired',
      });
    }
  }
}

export function requireAction(action: AuthAction) {
  @Injectable()
  class ActionPolicyGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
      const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
      const user = req.user;
      if (!user) {
        throw new UnauthorizedException({
          code: 'E_UNAUTHORIZED',
          message: 'Authentication required',
        });
      }
      if (!authorizeAction({ actorId: user.sub, role: user.role }, action)) {
        throw new ForbiddenException({
          code: 'E_FORBIDDEN',
          message: 'You do not have permission to perform this action',
        });
      }
      return true;
    }
  }
  return ActionPolicyGuard;
}
