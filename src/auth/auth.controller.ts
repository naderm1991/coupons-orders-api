import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { User } from '@prisma/client';
import { UserEntity } from '../users/entities/user.entity';
import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { AccessTokenDto } from './dto/access-token.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @UseGuards(ThrottlerGuard) // max AUTH_RATE_LIMIT requests per minute per IP → else 429
  @ApiTooManyRequestsResponse({ description: 'Too many attempts' })
  @Post('register')
  @ApiCreatedResponse({ type: UserEntity })
  @ApiBadRequestResponse({
    description: 'Invalid email or password too short/long',
  })
  @ApiConflictResponse({ description: 'Email already registered' })
  async register(@Body() dto: RegisterDto): Promise<UserEntity> {
    return new UserEntity(await this.auth.register(dto));
  }

  @Public()
  @UseGuards(ThrottlerGuard) // brute-force protection: same limit, counted separately
  @ApiTooManyRequestsResponse({ description: 'Too many attempts' })
  @Post('login')
  @HttpCode(200) // a login creates nothing, so 200 (Nest's default for POST is 201)
  @ApiOkResponse({ type: AccessTokenDto })
  @ApiUnauthorizedResponse({ description: 'Invalid email or password' })
  login(@Body() dto: LoginDto): Promise<AccessTokenDto> {
    return this.auth.login(dto);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOkResponse({ type: UserEntity })
  @ApiUnauthorizedResponse({ description: 'Missing, invalid or expired token' })
  me(@CurrentUser() user: User): UserEntity {
    return new UserEntity(user);
  }
}
