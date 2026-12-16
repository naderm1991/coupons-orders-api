import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { MAX_INT32 } from '../../common/constants';

// Body for POST /api/v1/coupons/:code/validate: "what would this coupon take off this cart?"
// Step 4 computes the subtotal from the real products; here the client sends it for a preview.
export class ValidateCouponDto {
  @ApiProperty({ example: 12000, description: 'Cart subtotal in cents' })
  @IsInt()
  @Min(0)
  @Max(MAX_INT32)
  subtotalCents: number;
}
