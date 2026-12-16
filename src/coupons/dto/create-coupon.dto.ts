import { ApiProperty } from '@nestjs/swagger';
import { DiscountType } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsISO8601,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { MAX_INT32 } from '../../common/constants';

// Request body for POST /api/v1/coupons (admin only).
// Each decorator checks ONE field. Rules that compare two fields (percent ≤ 100 only for
// PERCENTAGE; expiry in the future) live in couponDefinitionProblems() in coupon-rules.ts.
// Optional fields use ValidateIf(!== undefined), not @IsOptional(): null is still rejected.
export class CreateCouponDto {
  @ApiProperty({
    example: 'SAVE10',
    description: '3–50 letters, digits, "-" or "_". Saved in uppercase.',
  })
  @Matches(/^[A-Za-z0-9_-]{3,50}$/, {
    message: 'code must be 3–50 letters, digits, "-" or "_"',
  })
  code: string;

  @ApiProperty({ enum: DiscountType, example: DiscountType.PERCENTAGE })
  @IsEnum(DiscountType)
  type: DiscountType;

  @ApiProperty({
    example: 10,
    description: 'PERCENTAGE: whole percent 1–100. FIXED: amount in cents.',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_INT32)
  value: number;

  @ApiProperty({ example: 5000, required: false, default: 0 })
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_INT32)
  minOrderCents?: number;

  @ApiProperty({
    example: 100,
    required: false,
    description: 'Leave out for unlimited use',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_INT32)
  usageLimit?: number;

  @ApiProperty({
    example: '2027-01-31T22:00:00.000Z',
    required: false,
    description: 'ISO 8601 date-time. Leave out for no expiry.',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsISO8601({ strict: true })
  expiresAt?: string;

  @ApiProperty({ example: true, required: false, default: true })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  isActive?: boolean;
}
