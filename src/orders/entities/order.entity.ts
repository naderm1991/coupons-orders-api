import { ApiProperty } from '@nestjs/swagger';
import { Order, OrderItem } from '@prisma/client';
import { OrderItemEntity } from './order-item.entity';

export type OrderWithItems = Order & { items: OrderItem[] };

// The shape of an order in responses. couponId stays internal; couponCode is the snapshot.
export class OrderEntity {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ example: 7 })
  userId: number;

  @ApiProperty({ example: 'SAVE10', nullable: true, type: String })
  couponCode: string | null;

  @ApiProperty({ example: 'USD' })
  currency: string;

  @ApiProperty({ example: 9998 })
  subtotalCents: number;

  @ApiProperty({ example: 999 })
  discountCents: number;

  @ApiProperty({ example: 8999 })
  totalCents: number;

  @ApiProperty({ type: [OrderItemEntity] })
  items: OrderItemEntity[];

  @ApiProperty()
  createdAt: Date;

  constructor(order: OrderWithItems) {
    this.id = order.id;
    this.userId = order.userId;
    this.couponCode = order.couponCode;
    this.currency = order.currency;
    this.subtotalCents = order.subtotalCents;
    this.discountCents = order.discountCents;
    this.totalCents = order.totalCents;
    this.items = order.items.map((item) => new OrderItemEntity(item));
    this.createdAt = order.createdAt;
  }
}
