import { ApiProperty } from '@nestjs/swagger';
import { Coupon, DiscountType } from '@prisma/client';

// The shape of a coupon in API responses (admin routes only).
export class CouponEntity implements Coupon {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ example: 'SAVE10' })
  code: string;

  @ApiProperty({ enum: DiscountType, example: DiscountType.PERCENTAGE })
  type: DiscountType;

  @ApiProperty({ example: 10, description: 'Percent, or cents for FIXED' })
  value: number;

  @ApiProperty({ example: 5000 })
  minOrderCents: number;

  @ApiProperty({ example: 100, nullable: true, type: Number })
  usageLimit: number | null;

  @ApiProperty({ example: 0 })
  usedCount: number;

  @ApiProperty({ nullable: true, type: Date })
  expiresAt: Date | null;

  @ApiProperty({ example: true })
  isActive: boolean;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  constructor(coupon: Coupon) {
    Object.assign(this, coupon);
  }
}
