import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MAX_INT32 } from '../../common/constants';

// Limits keep one request small and the money math exact (see order-pricing.ts).
export const MAX_ITEMS_PER_ORDER = 50;
export const MAX_QUANTITY_PER_ITEM = 1000;

export class OrderItemDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  @Max(MAX_INT32)
  productId: number;

  @ApiProperty({ example: 2, minimum: 1, maximum: MAX_QUANTITY_PER_ITEM })
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY_PER_ITEM)
  quantity: number;
}

// Body for POST /api/v1/orders. The client sends WHAT it wants, never prices:
// prices, discount and totals are computed on the server from the database.
export class CreateOrderDto {
  @ApiProperty({ type: [OrderItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ITEMS_PER_ORDER)
  // One line per product: send quantity 3, not the same product three times.
  @ArrayUnique((item: OrderItemDto) => item?.productId, {
    message: 'items must not contain the same productId twice',
  })
  // @ValidateNested checks each item against OrderItemDto; @Type tells class-transformer
  // to build OrderItemDto objects first (otherwise they stay plain objects and aren't checked).
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items: OrderItemDto[];

  @ApiProperty({ example: 'SAVE10', required: false })
  @ValidateIf((_, value) => value !== undefined)
  @Matches(/^[A-Za-z0-9_-]{3,50}$/, {
    message: 'couponCode must be 3–50 letters, digits, "-" or "_"',
  })
  couponCode?: string;
}
