import { Test } from '@nestjs/testing';
import { NotificationType, User } from '@prisma/client';
import { OrderCreatedEvent } from '../../../src/events/order-created.event';
import {
  NotificationsService,
  orderConfirmedMessage,
} from '../../../src/notifications/notifications.service';
import { PrismaService } from '../../../src/prisma/prisma.service';

// Unit test with a fake Prisma. The real unique key, skipDuplicates and the counts
// run on Postgres in notifications.e2e-spec.ts.
describe('NotificationsService', () => {
  let service: NotificationsService;

  const prismaMock = {
    $transaction: jest.fn((queries: Promise<unknown>[]) =>
      Promise.all(queries),
    ),
    notification: { createMany: jest.fn(), findMany: jest.fn() },
    product: { count: jest.fn(), findMany: jest.fn() },
    user: { update: jest.fn() },
  };

  const orderData: OrderCreatedEvent['data'] = {
    id: 42,
    userId: 7,
    couponCode: 'SAVE10',
    currency: 'USD',
    subtotalCents: 9998,
    discountCents: 999,
    totalCents: 8999,
    itemCount: 3,
    items: [],
  };
  const event: OrderCreatedEvent = {
    eventId: 'e-1',
    eventType: 'order.created',
    version: 1,
    occurredAt: '2026-12-17T10:00:00.000Z',
    data: orderData,
  };

  const user = (newProductsSeenAt: Date | null): User => ({
    id: 7,
    email: 'jane@example.com',
    passwordHash: 'x',
    isAdmin: false,
    newProductsSeenAt,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();
    service = moduleRef.get(NotificationsService);
  });

  describe('orderConfirmedMessage', () => {
    it('with a coupon: items, total and the saving', () => {
      expect(orderConfirmedMessage(orderData)).toBe(
        'Order #42 confirmed: 3 items, total $89.99. You saved $9.99 with SAVE10.',
      );
    });

    it('without a coupon, one item: no saving, singular "item"', () => {
      expect(
        orderConfirmedMessage({
          ...orderData,
          itemCount: 1,
          couponCode: null,
          discountCents: 0,
          totalCents: 4999,
        }),
      ).toBe('Order #42 confirmed: 1 item, total $49.99.');
    });
  });

  describe('notifyOrderConfirmed', () => {
    it('writes one ORDER_CONFIRMED row for the buyer, skipping a duplicate event', async () => {
      prismaMock.notification.createMany.mockResolvedValue({ count: 1 });

      await expect(service.notifyOrderConfirmed(event)).resolves.toBe(1);

      expect(prismaMock.notification.createMany).toHaveBeenCalledWith({
        data: [
          {
            userId: 7,
            type: NotificationType.ORDER_CONFIRMED,
            eventId: 'e-1',
            orderId: 42,
            message: orderConfirmedMessage(orderData),
          },
        ],
        skipDuplicates: true,
      });
    });

    it('returns 0 when the row already exists (redelivered event)', async () => {
      prismaMock.notification.createMany.mockResolvedValue({ count: 0 });

      await expect(service.notifyOrderConfirmed(event)).resolves.toBe(0);
    });
  });

  it('findForUser returns only that user, newest first, at most 50', async () => {
    prismaMock.notification.findMany.mockResolvedValue([]);

    await service.findForUser(5);

    expect(prismaMock.notification.findMany).toHaveBeenCalledWith({
      where: { userId: 5 },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
  });

  describe('newProductsSummary', () => {
    beforeEach(() => {
      prismaMock.product.count.mockResolvedValue(3);
      prismaMock.product.findMany.mockResolvedValue([]);
    });

    it('counts in-stock products created after newProductsSeenAt', async () => {
      const seenAt = new Date('2026-12-10T00:00:00Z');

      await expect(service.newProductsSummary(user(seenAt))).resolves.toEqual({
        count: 3,
        since: seenAt,
        latest: [],
      });

      const where = { createdAt: { gt: seenAt }, stock: { gt: 0 } };
      expect(prismaMock.product.count).toHaveBeenCalledWith({ where });
      expect(prismaMock.product.findMany).toHaveBeenCalledWith({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 5,
      });
    });

    it('never looked → counts from when the account was created', async () => {
      const summary = await service.newProductsSummary(user(null));

      expect(summary.since).toEqual(new Date('2026-12-01T00:00:00Z'));
    });
  });

  it('markNewProductsSeen sets newProductsSeenAt (counter back to 0)', async () => {
    const now = new Date('2026-12-17T12:00:00Z');

    await service.markNewProductsSeen(7, now);

    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { newProductsSeenAt: now },
    });
  });
});
