import { Logger } from '@nestjs/common';
import { KafkaContext } from '@nestjs/microservices';
import { ProductCreatedEvent } from '../../../src/events/product-created.event';
import { ProductEventsController } from '../../../src/products/product-events.controller';

// Unit test for the Kafka consumer: call the handler like Nest would, with a fake context.
describe('ProductEventsController', () => {
  it('handles product.created and logs where it came from', () => {
    const log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const event: ProductCreatedEvent = {
      eventId: 'e-1',
      eventType: 'product.created',
      version: 1,
      occurredAt: '2026-12-16T00:00:00.000Z',
      data: {
        id: 7,
        name: 'Coffee mug',
        priceCents: 4999,
        stock: 10,
        createdAt: '2026-12-16T00:00:00.000Z',
      },
    };
    const context = {
      getPartition: () => 2,
      getMessage: () => ({ offset: '5' }),
    } as unknown as KafkaContext;

    new ProductEventsController().handleProductCreated(event, context);

    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/product 7 "Coffee mug".*partition 2, offset 5/),
    );
    log.mockRestore();
  });
});
