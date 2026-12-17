import { Logger } from '@nestjs/common';
import { KafkaContext } from '@nestjs/microservices';
import { OrderCreatedEvent } from '../../../src/events/order-created.event';
import { NotificationsService } from '../../../src/notifications/notifications.service';
import { OrderEventsController } from '../../../src/orders/order-events.controller';

// Unit test for the order.created consumer: call the handler like Nest would,
// with a fake Kafka context and a fake NotificationsService.
describe('OrderEventsController', () => {
  const event: OrderCreatedEvent = {
    eventId: 'e-1',
    eventType: 'order.created',
    version: 1,
    occurredAt: '2026-12-17T10:00:00.000Z',
    data: {
      id: 42,
      userId: 7,
      couponCode: null,
      currency: 'USD',
      subtotalCents: 4999,
      discountCents: 0,
      totalCents: 4999,
      itemCount: 1,
      items: [],
    },
  };
  const context = {
    getPartition: () => 1,
    getMessage: () => ({ offset: '8' }),
  } as unknown as KafkaContext;

  const notifications = { notifyOrderConfirmed: jest.fn() };
  const controller = new OrderEventsController(
    notifications as unknown as NotificationsService,
  );
  let log: jest.SpyInstance;

  beforeEach(() => {
    jest.resetAllMocks();
    log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
  });

  afterEach(() => log.mockRestore());

  it('logs where the event came from and notifies the buyer', async () => {
    notifications.notifyOrderConfirmed.mockResolvedValue(1);

    await controller.handleOrderCreated(event, context);

    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/order 42 \(user 7\).*partition 1, offset 8/),
    );
    expect(notifications.notifyOrderConfirmed).toHaveBeenCalledWith(event);
    expect(log).toHaveBeenCalledWith('Notified user 7: order 42 confirmed');
  });

  it('a redelivered event (0 created) is logged as a skipped duplicate', async () => {
    notifications.notifyOrderConfirmed.mockResolvedValue(0);

    await controller.handleOrderCreated(event, context);

    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/already sent \(duplicate delivery\)/),
    );
  });

  it('lets a database error reach Nest (logged, not swallowed)', async () => {
    notifications.notifyOrderConfirmed.mockRejectedValue(new Error('db down'));

    await expect(controller.handleOrderCreated(event, context)).rejects.toThrow(
      'db down',
    );
  });
});
