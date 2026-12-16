import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import { AccessTokenDto } from './dto/access-token.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

// bcrypt cost: 2^10 rounds. Slow on purpose (~50-100 ms), so guessing passwords is expensive.
export const BCRYPT_ROUNDS = 10;

@Injectable()
export class AuthService {
  // Compared against when the email doesn't exist, so "unknown email" and
  // "wrong password" take about the same time (no hint which emails are registered).
  private readonly dummyHash = bcrypt.hashSync('dummy-password', BCRYPT_ROUNDS);

  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto) {
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    return this.users.create({
      email: normalizeEmail(dto.email),
      passwordHash,
    });
  }

  async login(dto: LoginDto): Promise<AccessTokenDto> {
    const user = await this.users.findByEmail(normalizeEmail(dto.email));
    const passwordOk = await bcrypt.compare(
      dto.password,
      user?.passwordHash ?? this.dummyHash,
    );

    // Same message for both cases: don't reveal whether the email exists.
    if (!user || !passwordOk) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return {
      accessToken: await this.jwt.signAsync({ sub: user.id }),
      tokenType: 'Bearer',
      expiresIn: this.config.get<string>('JWT_EXPIRES_IN', '1h'),
    };
  }
}

// "Jane@Example.com " and "jane@example.com" are the same account.
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
