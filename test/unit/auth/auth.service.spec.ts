import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../../../src/users/users.service';
import { AuthService } from '../../../src/auth/auth.service';

// Unit test: AuthService with fake UsersService and JwtService (no database).
describe('AuthService', () => {
  let service: AuthService;

  const usersMock = { create: jest.fn(), findByEmail: jest.fn() };
  const jwtMock = { signAsync: jest.fn() };
  const configMock = { get: jest.fn().mockReturnValue('1h') };

  const jane = async (password = 'correct-horse'): Promise<User> => ({
    id: 7,
    email: 'jane@example.com',
    passwordHash: await bcrypt.hash(password, 4), // low cost: fast tests
    isAdmin: false,
    newProductsSeenAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: usersMock },
        { provide: JwtService, useValue: jwtMock },
        { provide: ConfigService, useValue: configMock },
      ],
    }).compile();
    service = moduleRef.get(AuthService);
  });

  describe('register', () => {
    it('stores a bcrypt hash, never the password itself', async () => {
      usersMock.create.mockImplementation(async (data) => data);

      await service.register({
        email: 'jane@example.com',
        password: 'correct-horse',
      });

      const { passwordHash } = usersMock.create.mock.calls[0][0];
      expect(passwordHash).not.toBe('correct-horse');
      expect(await bcrypt.compare('correct-horse', passwordHash)).toBe(true);
    });

    it('normalizes the email (trim + lowercase)', async () => {
      usersMock.create.mockImplementation(async (data) => data);

      await service.register({
        email: '  Jane@Example.COM ',
        password: 'correct-horse',
      });

      expect(usersMock.create.mock.calls[0][0].email).toBe('jane@example.com');
    });
  });

  describe('login', () => {
    it('returns a Bearer token with the user id as "sub"', async () => {
      usersMock.findByEmail.mockResolvedValue(await jane());
      jwtMock.signAsync.mockResolvedValue('signed.jwt.token');

      await expect(
        service.login({ email: 'Jane@example.com', password: 'correct-horse' }),
      ).resolves.toEqual({
        accessToken: 'signed.jwt.token',
        tokenType: 'Bearer',
        expiresIn: '1h',
      });
      expect(jwtMock.signAsync).toHaveBeenCalledWith({ sub: 7 });
      expect(usersMock.findByEmail).toHaveBeenCalledWith('jane@example.com');
    });

    it('wrong password → 401 "Invalid email or password"', async () => {
      usersMock.findByEmail.mockResolvedValue(await jane());

      await expect(
        service.login({
          email: 'jane@example.com',
          password: 'wrong-password',
        }),
      ).rejects.toThrow(new UnauthorizedException('Invalid email or password'));
      expect(jwtMock.signAsync).not.toHaveBeenCalled();
    });

    it('unknown email → the SAME 401 message (does not reveal which emails exist)', async () => {
      usersMock.findByEmail.mockResolvedValue(null);

      await expect(
        service.login({
          email: 'nobody@example.com',
          password: 'whatever-123',
        }),
      ).rejects.toThrow(new UnauthorizedException('Invalid email or password'));
    });
  });
});
