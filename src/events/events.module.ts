import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientKafka, ClientProxyFactory } from '@nestjs/microservices';
import { EventPublisher } from './event-publisher';
import { kafkaOptions } from './kafka.config';
import { KafkaEventPublisher } from './kafka-event-publisher';
import { NoopEventPublisher } from './noop-event-publisher';

// Provides EventPublisher to every module (@Global), like PrismaModule does for the database.
// Kafka is optional: no KAFKA_BROKERS → events are skipped, the API still works.
@Module({
  providers: [
    {
      provide: EventPublisher,
      inject: [ConfigService],
      useFactory: (config: ConfigService): EventPublisher => {
        const brokers = config.get<string>('KAFKA_BROKERS');
        if (!brokers) return new NoopEventPublisher();

        const client = ClientProxyFactory.create(
          kafkaOptions(brokers),
        ) as ClientKafka;
        return new KafkaEventPublisher(client);
      },
    },
  ],
  exports: [EventPublisher],
})
@Global()
export class EventsModule {}
