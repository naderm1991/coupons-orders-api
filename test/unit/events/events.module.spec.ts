import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { EventPublisher } from '../../../src/events/event-publisher';
import { EventsModule } from '../../../src/events/events.module';
import { KafkaEventPublisher } from '../../../src/events/kafka-event-publisher';
import { NoopEventPublisher } from '../../../src/events/noop-event-publisher';

// Which publisher does the app get? Depends only on KAFKA_BROKERS.
// compile() builds the providers without calling onModuleInit, so no Kafka connection is made.
describe('EventsModule', () => {
  async function publisherFor(env: Record<string, string>) {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true, // same as AppModule
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [() => env],
        }),
        EventsModule,
      ],
    }).compile();
    return moduleRef.get(EventPublisher);
  }

  it('uses the no-op publisher when KAFKA_BROKERS is not set', async () => {
    const publisher = await publisherFor({});
    expect(publisher).toBeInstanceOf(NoopEventPublisher);
    await expect(
      publisher.publish('product.created', '1', {}),
    ).resolves.toBeUndefined();
  });

  it('uses the Kafka publisher when KAFKA_BROKERS is set', async () => {
    const publisher = await publisherFor({ KAFKA_BROKERS: 'localhost:9092' });
    expect(publisher).toBeInstanceOf(KafkaEventPublisher);
  });
});
