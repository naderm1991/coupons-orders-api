import { ApiProperty } from '@nestjs/swagger';
import { Notification, NotificationType } from '@prisma/client';

// The shape of a notification in responses. userId and eventId stay internal.
export class NotificationEntity {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({
    enum: NotificationType,
    example: NotificationType.ORDER_CONFIRMED,
  })
  type: NotificationType;

  @ApiProperty({ example: 42, nullable: true, type: Number })
  orderId: number | null;

  @ApiProperty({
    example:
      'Order #42 confirmed: 3 items, total $85.00. You saved $9.99 with SAVE10.',
  })
  message: string;

  @ApiProperty({ nullable: true, type: Date })
  readAt: Date | null;

  @ApiProperty()
  createdAt: Date;

  constructor(notification: Notification) {
    this.id = notification.id;
    this.type = notification.type;
    this.orderId = notification.orderId;
    this.message = notification.message;
    this.readAt = notification.readAt;
    this.createdAt = notification.createdAt;
  }
}
