import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { kafkaOptions } from './events/kafka.config';
import { ensureKafkaTopics } from './events/kafka-topics';
import { setupSwagger } from './swagger';

// Entry point: only starts the app. Global behaviour (validation, serialization,
// later filters and guards) is registered in AppModule so tests get it too.
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  setupSwagger(app);

  // Hybrid app: the same process serves HTTP and consumes Kafka events
  // (@EventPattern handlers, e.g. ProductEventsController). Only when Kafka is configured.
  const brokers = process.env.KAFKA_BROKERS;
  if (brokers) {
    await ensureKafkaTopics(brokers);
    app.connectMicroservice(kafkaOptions(brokers));
    await app.startAllMicroservices();
  }

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
