import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AuthenticatedRequest } from '../auth.types';

// @CurrentUser() user: User → the user JwtAuthGuard attached to the request.
// Like Laravel's $request->user() / auth()->user().
export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<AuthenticatedRequest>().user,
);
