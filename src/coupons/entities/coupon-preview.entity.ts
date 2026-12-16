import { ApiProperty } from '@nestjs/swagger';

// Answer of the validate route: the discount this coupon gives on this subtotal.
// Only amounts, no coupon internals (usage counts, limits) for non-admin users.
export class CouponPreviewEntity {
  @ApiProperty({ example: 'SAVE10' })
  code: string;

  @ApiProperty({ example: 12000 })
  subtotalCents: number;

  @ApiProperty({ example: 1200 })
  discountCents: number;

  @ApiProperty({ example: 10800 })
  totalCents: number;

  constructor(preview: CouponPreviewEntity) {
    Object.assign(this, preview);
  }
}
