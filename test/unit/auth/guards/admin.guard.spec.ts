import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AdminGuard } from '../../../../src/auth/guards/admin.guard';

describe('AdminGuard', () => {
  const contextFor = (user?: { isAdmin: boolean }) =>
    ({
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    }) as unknown as ExecutionContext;

  const guardWhere = (adminOnly: boolean) =>
    new AdminGuard({
      getAllAndOverride: () => adminOnly,
    } as unknown as Reflector);

  it('lets anyone through routes without @AdminOnly()', () => {
    expect(guardWhere(false).canActivate(contextFor({ isAdmin: false }))).toBe(
      true,
    );
  });

  it('lets an admin through @AdminOnly() routes', () => {
    expect(guardWhere(true).canActivate(contextFor({ isAdmin: true }))).toBe(
      true,
    );
  });

  it('refuses a normal user on @AdminOnly() routes with 403', () => {
    expect(() =>
      guardWhere(true).canActivate(contextFor({ isAdmin: false })),
    ).toThrow(ForbiddenException);
  });
});
