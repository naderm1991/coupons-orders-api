import { applyDecorators, SetMetadata } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

export const ADMIN_ONLY_KEY = 'adminOnly';

// Marks a route as admin-only (checked by the global AdminGuard) and documents it in Swagger.
export const AdminOnly = () =>
  applyDecorators(
    SetMetadata(ADMIN_ONLY_KEY, true),
    ApiBearerAuth(),
    ApiUnauthorizedResponse({
      description: 'Missing, invalid or expired token',
    }),
    ApiForbiddenResponse({ description: 'Admin access required' }),
  );
