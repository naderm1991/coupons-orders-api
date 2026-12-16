import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ClientKafka } from '@nestjs/microservices';
import { lastValueFrom } from 'rxjs';
import { EventPublisher } from './event-publisher';

// The Kafka PRODUCER. Wraps Nest's ClientKafka.
@Injectable()
export class KafkaEventPublisher
  extends EventPublisher
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(KafkaEventPublisher.name);

  constructor(private readonly client: ClientKafka) {
    super();
  }

  // Connect once at startup. If KAFKA_BROKERS is set but Kafka is down,
  // the app fails to start (like a missing database), instead of failing later.
  async onModuleInit() {
    await this.client.connect();
    this.logger.log('Connected to Kafka');
  }

  async onModuleDestroy() {
    await this.client.close();
  }

  async publish(topic: string, key: string, event: object): Promise<void> {
    // emit() returns a cold Observable: nothing is sent until we subscribe,
    // and lastValueFrom() both subscribes and waits for Kafka to confirm.
    await lastValueFrom(this.client.emit(topic, { key, value: event }));
    this.logger.log(`Published ${topic} (key ${key})`);
  }
}
