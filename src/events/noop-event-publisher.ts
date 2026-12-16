import { Injectable, Logger } from '@nestjs/common';
import { EventPublisher } from './event-publisher';

// Used when KAFKA_BROKERS is not set: the app works without Kafka
// (local development, e2e tests) and events are only logged at debug level.
@Injectable()
export class NoopEventPublisher extends EventPublisher {
  private readonly logger = new Logger(NoopEventPublisher.name);

  publish(topic: string, key: string): Promise<void> {
    this.logger.debug(`Kafka disabled, skipped ${topic} (key ${key})`);
    return Promise.resolve();
  }
}
