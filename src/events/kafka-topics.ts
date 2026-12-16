import { Logger } from '@nestjs/common';
import { Kafka, logLevel } from 'kafkajs';
import { TOPICS } from './kafka.config';

// Creates our topics before the consumer subscribes. Without this, on a fresh Kafka the
// consumer starts before "product.created" exists and crashes with
// "This server does not host this topic-partition".
// Safe to run on every start: existing topics are left as they are.
export async function ensureKafkaTopics(brokers: string): Promise<void> {
  const admin = new Kafka({
    clientId: 'coupons-orders-api-admin',
    brokers: brokers.split(',').map((b) => b.trim()),
    logLevel: logLevel.WARN,
  }).admin();

  await admin.connect();
  try {
    const created = await admin.createTopics({
      waitForLeaders: true,
      topics: Object.values(TOPICS).map((topic) => ({
        topic,
        numPartitions: 3, // up to 3 consumers in one group can read in parallel
        replicationFactor: 1, // one broker locally; 3 in production
      })),
    });
    if (created) new Logger('Kafka').log('Created Kafka topics');
  } finally {
    await admin.disconnect();
  }
}
