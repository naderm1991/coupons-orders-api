import { Injectable } from '@nestjs/common';
import { Notification, NotificationType, Product, User } from '@prisma/client';
import { OrderCreatedEvent } from '../events/order-created.event';
import { PrismaService } from '../prisma/prisma.service';

// The newest personal notifications a user sees.
export const NOTIFICATIONS_PAGE_SIZE = 50;

// How many of the new products are returned with the count (for a preview strip).
export const NEW_PRODUCTS_PREVIEW_SIZE = 5;

export interface NewProductsSummary {
  count: number;
  since: Date;
  latest: Product[];
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

// "Order #42 confirmed: 3 items, total $85.00. You saved $9.99 with SAVE10."
export function orderConfirmedMessage(data: OrderCreatedEvent['data']): string {
  const items = `${data.itemCount} item${data.itemCount === 1 ? '' : 's'}`;
  const saved =
    data.discountCents > 0 && data.couponCode
      ? `. You saved ${money(data.discountCents)} with ${data.couponCode}`
      : '';
  return `Order #${data.id} confirmed: ${items}, total ${money(data.totalCents)}${saved}.`;
}

// Two kinds of notification, built in two different ways on purpose:
//
// 1. PERSONAL ("Order #42 confirmed"): one row per event, written by a Kafka consumer
//    (fan-out on WRITE). Each row is different, and only one customer gets it.
//
// 2. BROADCAST ("You have 5 new products"): the same for everyone, so nothing is written
//    per customer. It is counted when the customer asks (fan-out on READ):
//    in-stock products created after the customer's newProductsSeenAt.
//    A new product costs 0 writes, however many customers there are.
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  // Called by the order.created consumer. Returns 1 if created, 0 if this event was
  // already handled: Kafka delivers at least once, and the unique (userId, eventId) key +
  // skipDuplicates (INSERT ... ON CONFLICT DO NOTHING) turns a redelivery into a no-op.
  async notifyOrderConfirmed(event: OrderCreatedEvent): Promise<number> {
    const result = await this.prisma.notification.createMany({
      data: [
        {
          userId: event.data.userId,
          type: NotificationType.ORDER_CONFIRMED,
          eventId: event.eventId,
          orderId: event.data.id,
          message: orderConfirmedMessage(event.data),
        },
      ],
      skipDuplicates: true,
    });
    return result.count;
  }

  findForUser(userId: number): Promise<Notification[]> {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: NOTIFICATIONS_PAGE_SIZE,
    });
  }

  // "You have N new products": in-stock products created since the user last looked.
  // Never looked → since the account was created (a brand-new user starts at 0).
  // Both queries use the Product(createdAt) index.
  async newProductsSummary(user: User): Promise<NewProductsSummary> {
    const since = user.newProductsSeenAt ?? user.createdAt;
    const where = { createdAt: { gt: since }, stock: { gt: 0 } };

    const [count, latest] = await this.prisma.$transaction([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: NEW_PRODUCTS_PREVIEW_SIZE,
      }),
    ]);
    return { count, since, latest };
  }

  // The customer opened New Arrivals: the counter goes back to 0.
  async markNewProductsSeen(userId: number, now = new Date()): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { newProductsSeenAt: now },
    });
  }
}
