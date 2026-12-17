import { Controller, Logger } from '@nestjs/common';
import {
  Ctx,
  EventPattern,
  KafkaContext,
  Payload,
} from '@nestjs/microservices';
import { Public } from '../auth/decorators/public.decorator';
import { TOPICS } from '../events/kafka.config';
import { OrderCreatedEvent } from '../events/order-created.event';
import { NotificationsService } from '../notifications/notifications.service';

// Kafka CONSUMER for order.created: "Order #42 confirmed" for the buyer.
//
// Why a consumer and not inside POST /orders: the order's transaction (stock, coupon use)
// must stay short and must not fail because of a notification. The order is committed,
// the event is published, and the notification follows a moment later.
//
// @Public(): the global JwtAuthGuard also runs for Kafka handlers, and a Kafka message
// has no Authorization header. Full walkthrough: docs/kafka-consumer-notifications.md
@Public()
@Controller()
export class OrderEventsController {
  private readonly logger = new Logger(OrderEventsController.name);

  constructor(private readonly notifications: NotificationsService) {}

  @EventPattern(TOPICS.orderCreated)
  async handleOrderCreated(
    @Payload() event: OrderCreatedEvent,
    @Ctx() context: KafkaContext,
  ): Promise<void> {
    const { id, userId } = event.data;
    const where = `partition ${context.getPartition()}, offset ${context.getMessage().offset}`;
    this.logger.log(
      `Received ${event.eventType} for order ${id} (user ${userId}) from ${where}`,
    );

    // Idempotent: a redelivered event returns 0 (unique userId + eventId).
    // If this throws (e.g. database down), the error reaches Nest and is logged.
    const created = await this.notifications.notifyOrderConfirmed(event);
    this.logger.log(
      created === 1
        ? `Notified user ${userId}: order ${id} confirmed`
        : `Order ${id} confirmation already sent (duplicate delivery), skipped`,
    );
  }
}
