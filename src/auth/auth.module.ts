import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AdminGuard } from './guards/admin.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

@Module({
  imports: [
    UsersModule,
    // Secret and expiry come from the environment (validated at startup).
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { expiresIn: config.get<string>('JWT_EXPIRES_IN', '1h') },
      }),
    }),
    // Rate limit for login and register (brute-force protection), applied with
    // @UseGuards(ThrottlerGuard) in AuthController, not globally.
    // Default: 5 requests per minute per IP and per route; AUTH_RATE_LIMIT overrides it.
    // The counters live in memory: with several app instances, use Redis storage instead.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [
          {
            ttl: 60_000, // 1 minute, in milliseconds
            limit: Number(config.get('AUTH_RATE_LIMIT', 5)),
          },
        ],
        errorMessage: 'Too many attempts. Try again in a minute.',
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    // APP_GUARD makes these global for the whole app, even though they are declared here
    // (this module has the JwtService and UsersService they need). Order matters:
    // first "who are you?" (401), then "are you allowed?" (403).
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: AdminGuard },
  ],
})
export class AuthModule {}
