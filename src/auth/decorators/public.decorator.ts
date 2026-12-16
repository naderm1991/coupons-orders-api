import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

// Every route needs a valid token by default (global JwtAuthGuard).
// @Public() marks the exceptions: login, register, reading products.
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
