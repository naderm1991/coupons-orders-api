import { ApiProperty } from '@nestjs/swagger';
import { OrderItem } from '@prisma/client';

// One line of an order, as it was at checkout (name and price are copies).
export class OrderItemEntity {
  @ApiProperty({ example: 1 })
  productId: number;

  @ApiProperty({ example: 'Coffee mug' })
  productName: string;

  @ApiProperty({ example: 4999 })
  unitPriceCents: number;

  @ApiProperty({ example: 2 })
  quantity: number;

  @ApiProperty({ example: 9998 })
  lineTotalCents: number;

  constructor(item: OrderItem) {
    // Copy only the public fields: the row id and orderId stay internal.
    this.productId = item.productId;
    this.productName = item.productName;
    this.unitPriceCents = item.unitPriceCents;
    this.quantity = item.quantity;
    this.lineTotalCents = item.lineTotalCents;
  }
}
