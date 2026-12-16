import { User } from '@prisma/client';
import { Request } from 'express';

// What we put inside the JWT. "sub" (subject) is the standard claim for "who this token is for".
export interface JwtPayload {
  sub: number;
}

// A request after JwtAuthGuard: the logged-in user is attached as request.user.
export interface AuthenticatedRequest extends Request {
  user?: User;
}
