import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { AdminOnly } from '../auth/decorators/admin-only.decorator';
import { CouponsService } from './coupons.service';
import { CreateCouponDto } from './dto/create-coupon.dto';
import { ValidateCouponDto } from './dto/validate-coupon.dto';
import { CouponPreviewEntity } from './entities/coupon-preview.entity';
import { CouponEntity } from './entities/coupon.entity';

// HTTP layer only. Admins create and read coupons; any logged-in user can preview one
// (the global JwtAuthGuard already requires a token, since these routes are not @Public()).
@ApiTags('coupons')
@Controller('coupons')
export class CouponsController {
  constructor(private readonly couponsService: CouponsService) {}

  @Post()
  @AdminOnly()
  @ApiCreatedResponse({ type: CouponEntity })
  @ApiBadRequestResponse({ description: 'Invalid body' })
  @ApiConflictResponse({
    description: 'A coupon with this code already exists',
  })
  async create(@Body() dto: CreateCouponDto): Promise<CouponEntity> {
    return new CouponEntity(await this.couponsService.create(dto));
  }

  @Get(':code')
  @AdminOnly()
  @ApiOkResponse({ type: CouponEntity })
  @ApiNotFoundResponse({ description: 'Coupon not found' })
  async findOne(@Param('code') code: string): Promise<CouponEntity> {
    return new CouponEntity(await this.couponsService.findByCode(code));
  }

  // POST, not GET: it takes a body (the subtotal). 200, not 201: nothing is created.
  @Post(':code/validate')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOkResponse({ type: CouponPreviewEntity })
  @ApiBadRequestResponse({ description: 'Invalid body' })
  @ApiUnauthorizedResponse({ description: 'Missing, invalid or expired token' })
  @ApiNotFoundResponse({ description: 'Coupon not found' })
  @ApiUnprocessableEntityResponse({
    description:
      'Coupon can’t be used: reason is INACTIVE, EXPIRED, USAGE_LIMIT_REACHED or MIN_ORDER_NOT_MET',
  })
  async validate(
    @Param('code') code: string,
    @Body() dto: ValidateCouponDto,
  ): Promise<CouponPreviewEntity> {
    return new CouponPreviewEntity(
      await this.couponsService.preview(code, dto.subtotalCents),
    );
  }
}
