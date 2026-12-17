import { Controller, Logger } from '@nestjs/common';
import {
  Ctx,
  EventPattern,
  KafkaContext,
  Payload,
} from '@nestjs/microservices';
import { Public } from '../auth/decorators/public.decorator';
import { TOPICS } from '../events/kafka.config';
import { ProductCreatedEvent } from '../events/product-created.event';

// The Kafka CONSUMER. Not an HTTP controller: it has no routes.
// main.ts connects a Kafka microservice (only when KAFKA_BROKERS is set); Nest then
// keeps asking Kafka for new messages and calls the method whose @EventPattern
// matches the topic. Like a Laravel queue listener.
//
// @Public(): the global JwtAuthGuard also runs for Kafka handlers, and a Kafka
// message has no Authorization header. Without this, every event would be rejected.
@Public()
@Controller()
export class ProductEventsController {
  private readonly logger = new Logger(ProductEventsController.name);

  @EventPattern(TOPICS.productCreated)
  handleProductCreated(
    @Payload() event: ProductCreatedEvent,
    @Ctx() context: KafkaContext,
  ) {
    const { id, name, priceCents } = event.data;
    this.logger.log(
      `Received ${event.eventType} for product ${id} "${name}" (${priceCents} cents) ` +
        `from partition ${context.getPartition()}, offset ${context.getMessage().offset}`,
    );

    // Real-world work would go here: update a search index, warm a cache...
    // Keep it idempotent (skip an eventId you've seen): Kafka delivers at least once.
    //
    // Not here on purpose: "You have N new products". Writing one notification per customer
    // per product would be 100,000 rows per product; instead it is counted when the customer
    // asks (NotificationsService.newProductsSummary). See docs/kafka-consumer-notifications.md.
  }
}
