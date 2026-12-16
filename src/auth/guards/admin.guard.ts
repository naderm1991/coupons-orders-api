import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedRequest } from '../auth.types';
import { ADMIN_ONLY_KEY } from '../decorators/admin-only.decorator';

// Global guard, runs after JwtAuthGuard: routes marked @AdminOnly() need isAdmin.
// 401 = "who are you?" (no/invalid token, from JwtAuthGuard)
// 403 = "I know who you are, but you're not allowed" (from here)
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const adminOnly = this.reflector.getAllAndOverride<boolean>(
      ADMIN_ONLY_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!adminOnly) return true;

    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user?.isAdmin) throw new ForbiddenException('Admin access required');
    return true;
  }
}
