import { KafkaOptions, Transport } from '@nestjs/microservices';
import { Partitioners } from 'kafkajs';

// Topic names in one place, so the producer and the consumer can't drift apart.
export const TOPICS = {
  productCreated: 'product.created',
  orderCreated: 'order.created',
} as const;

// Shared Kafka settings for both sides:
// - the PRODUCER (KafkaEventPublisher) that writes events,
// - the CONSUMER (main.ts → connectMicroservice) that reads them with @EventPattern.
// brokers: from KAFKA_BROKERS, e.g. "localhost:9092" or "kafka1:9092,kafka2:9092".
export function kafkaOptions(brokers: string): KafkaOptions {
  return {
    transport: Transport.KAFKA,
    options: {
      client: {
        clientId: 'coupons-orders-api',
        brokers: brokers.split(',').map((b) => b.trim()),
      },
      // Nest adds "-server" to this name for the consumer: group "coupons-orders-api-server".
      consumer: { groupId: 'coupons-orders-api' },
      producer: {
        // Idempotent: if a send is retried after a network error, Kafka drops the duplicate.
        idempotent: true,
        maxInFlightRequests: 1,
        // KafkaJS's current default (murmur2, same as Java clients); set explicitly to
        // silence its "default partitioner changed" warning.
        createPartitioner: Partitioners.DefaultPartitioner,
      },
      // The API only writes events; it never waits for replies, so no reply consumer.
      producerOnlyMode: true,
      // A new consumer group starts at the oldest event instead of only new ones.
      subscribe: { fromBeginning: true },
    },
  };
}
