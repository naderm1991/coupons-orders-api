import { randomUUID } from 'node:crypto';
import { OrderWithItems } from '../orders/entities/order.entity';
import { TOPICS } from './kafka.config';

// The message written to the "order.created" topic, after the order's transaction commits.
// A FACT about the past ("an order was placed"). Consumers depend on this shape:
// changing it is a breaking change, so bump `version`.
export interface OrderCreatedEvent {
  eventId: string; // unique per event, so consumers can skip a duplicate delivery
  eventType: typeof TOPICS.orderCreated;
  version: 1;
  occurredAt: string; // ISO date
  data: {
    id: number;
    userId: number;
    couponCode: string | null;
    currency: string;
    subtotalCents: number;
    discountCents: number;
    totalCents: number;
    itemCount: number; // sum of quantities
    items: {
      productId: number;
      productName: string;
      quantity: number;
      lineTotalCents: number;
    }[];
  };
}

export function orderCreatedEvent(order: OrderWithItems): OrderCreatedEvent {
  return {
    eventId: randomUUID(),
    eventType: TOPICS.orderCreated,
    version: 1,
    occurredAt: new Date().toISOString(),
    data: {
      id: order.id,
      userId: order.userId,
      couponCode: order.couponCode,
      currency: order.currency,
      subtotalCents: order.subtotalCents,
      discountCents: order.discountCents,
      totalCents: order.totalCents,
      itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
      items: order.items.map((item) => ({
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
        lineTotalCents: item.lineTotalCents,
      })),
    },
  };
}
