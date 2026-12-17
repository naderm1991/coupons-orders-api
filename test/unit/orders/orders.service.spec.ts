import { Logger, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Coupon, DiscountType, Product } from '@prisma/client';
import { CouponRejectedException } from '../../../src/coupons/coupon-rejected.exception';
import { CouponsService } from '../../../src/coupons/coupons.service';
import { EventPublisher } from '../../../src/events/event-publisher';
import { OrderRejectedException } from '../../../src/orders/order-rejected.exception';
import { OrdersService } from '../../../src/orders/orders.service';
import { PrismaService } from '../../../src/prisma/prisma.service';

// Unit test: OrdersService with a fake Prisma and a fake transaction client.
// $transaction(fn) just calls fn(tx), so we can check which writes ran and in what order.
// The real race (two orders at once) is tested end to end on Postgres (orders.e2e-spec.ts).
describe('OrdersService', () => {
  let service: OrdersService;
  const now = new Date('2026-12-16T12:00:00.000Z');

  const tx = {
    product: { findMany: jest.fn() },
    order: { create: jest.fn() },
    $executeRaw: jest.fn(),
  };
  const prismaMock = {
    $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    order: { findMany: jest.fn(), findFirst: jest.fn() },
  };
  const couponsMock = { findByCode: jest.fn(), claimUse: jest.fn() };
  // Fake publisher: lets tests check the order.created event, without Kafka.
  const eventsMock = { publish: jest.fn() };

  const product = (id: number, priceCents: number, stock: number): Product => ({
    id,
    name: `Product ${id}`,
    priceCents,
    stock,
    createdAt: now,
    updatedAt: now,
  });

  const save10: Coupon = {
    id: 5,
    code: 'SAVE10',
    type: DiscountType.PERCENTAGE,
    value: 10,
    minOrderCents: 0,
    usageLimit: 1,
    usedCount: 0,
    expiresAt: null,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    tx.product.findMany.mockReset();
    // The saved order: what was written, plus the columns Postgres fills in.
    tx.order.create.mockReset().mockImplementation(({ data }) => ({
      id: 42,
      currency: 'USD',
      createdAt: now,
      ...data,
      items: data.items.create,
    }));
    eventsMock.publish.mockReset().mockResolvedValue(undefined);
    tx.$executeRaw.mockReset().mockResolvedValue(1); // every stock UPDATE matches 1 row
    couponsMock.findByCode.mockReset();
    couponsMock.claimUse.mockReset().mockResolvedValue(true);

    const moduleRef = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: CouponsService, useValue: couponsMock },
        { provide: EventPublisher, useValue: eventsMock },
      ],
    }).compile();
    service = moduleRef.get(OrdersService);
  });

  it('saves the order with snapshot lines, discount and total, and takes stock and one coupon use', async () => {
    tx.product.findMany.mockResolvedValue([
      product(2, 350, 5),
      product(1, 4999, 5),
    ]);
    couponsMock.findByCode.mockResolvedValue(save10);

    await service.create(
      7,
      {
        items: [
          { productId: 2, quantity: 1 },
          { productId: 1, quantity: 2 },
        ],
        couponCode: 'save10',
      },
      now,
    );

    // The coupon lookup runs inside the transaction (tx passed through).
    expect(couponsMock.findByCode).toHaveBeenCalledWith('save10', tx);
    // Stock taken once per product, in ascending productId order (no deadlocks).
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.$executeRaw.mock.calls.map((call) => call.slice(1))).toEqual([
      [2, 1, 2],
      [1, 2, 1],
    ]);
    expect(couponsMock.claimUse).toHaveBeenCalledWith(5, tx);
    expect(tx.order.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 7,
          couponId: 5,
          couponCode: 'SAVE10',
          subtotalCents: 10348,
          discountCents: 1034, // 10% of 10348 = 1034.8 → rounded down
          totalCents: 9314,
          items: {
            create: [
              expect.objectContaining({ productId: 1, lineTotalCents: 9998 }),
              expect.objectContaining({ productId: 2, lineTotalCents: 350 }),
            ],
          },
        }),
      }),
    );
  });

  it('without a coupon: no coupon lookup, no coupon use, discount 0', async () => {
    tx.product.findMany.mockResolvedValue([product(1, 1000, 5)]);

    await service.create(7, { items: [{ productId: 1, quantity: 1 }] }, now);

    expect(couponsMock.findByCode).not.toHaveBeenCalled();
    expect(couponsMock.claimUse).not.toHaveBeenCalled();
    expect(tx.order.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          couponId: null,
          couponCode: null,
          discountCents: 0,
          totalCents: 1000,
        }),
      }),
    );
  });

  it('missing product → 404, nothing written', async () => {
    tx.product.findMany.mockResolvedValue([]);

    await expect(
      service.create(7, { items: [{ productId: 9, quantity: 1 }] }, now),
    ).rejects.toThrow(NotFoundException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it('not enough stock on the first read → 422 OUT_OF_STOCK, nothing written', async () => {
    tx.product.findMany.mockResolvedValue([product(1, 1000, 1)]);

    await expect(
      service.create(7, { items: [{ productId: 1, quantity: 2 }] }, now),
    ).rejects.toMatchObject({ response: { reason: 'OUT_OF_STOCK' } });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('coupon breaks a rule → 422 with the coupon reason, nothing written', async () => {
    tx.product.findMany.mockResolvedValue([product(1, 1000, 5)]);
    couponsMock.findByCode.mockResolvedValue({ ...save10, isActive: false });

    await expect(
      service.create(
        7,
        { items: [{ productId: 1, quantity: 1 }], couponCode: 'SAVE10' },
        now,
      ),
    ).rejects.toMatchObject({ response: { reason: 'INACTIVE' } });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(couponsMock.claimUse).not.toHaveBeenCalled();
  });

  it('stock UPDATE matches 0 rows (another order was faster) → 422 OUT_OF_STOCK, no order', async () => {
    tx.product.findMany.mockResolvedValue([product(1, 1000, 1)]);
    tx.$executeRaw.mockResolvedValue(0);

    const error = await service
      .create(7, { items: [{ productId: 1, quantity: 1 }] }, now)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OrderRejectedException);
    expect(error).toMatchObject({ response: { reason: 'OUT_OF_STOCK' } });
    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it('coupon claim fails (last use taken by another order) → 422 USAGE_LIMIT_REACHED, no order', async () => {
    tx.product.findMany.mockResolvedValue([product(1, 1000, 5)]);
    couponsMock.findByCode.mockResolvedValue(save10);
    couponsMock.claimUse.mockResolvedValue(false);

    const error = await service
      .create(
        7,
        { items: [{ productId: 1, quantity: 1 }], couponCode: 'SAVE10' },
        now,
      )
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CouponRejectedException);
    expect(error).toMatchObject({
      response: { reason: 'USAGE_LIMIT_REACHED' },
    });
    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it('findOneForUser looks up by id AND user, and gives 404 for another user’s order', async () => {
    prismaMock.order.findFirst.mockResolvedValue(null);

    await expect(service.findOneForUser(3, 7)).rejects.toThrow(
      NotFoundException,
    );
    expect(prismaMock.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 3, userId: 7 } }),
    );
  });

  it('findAllForUser only asks for the caller’s orders, newest first', async () => {
    prismaMock.order.findMany.mockResolvedValue([]);

    await service.findAllForUser(7);

    expect(prismaMock.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 7 },
        orderBy: { id: 'desc' },
      }),
    );
  });

  describe('order.created event', () => {
    const placeOrder = () => {
      tx.product.findMany.mockResolvedValue([product(1, 1000, 5)]);
      couponsMock.findByCode.mockResolvedValue(save10);
      return service.create(
        7,
        { items: [{ productId: 1, quantity: 3 }], couponCode: 'SAVE10' },
        now,
      );
    };

    it('is published after the commit, keyed by order id, with the buyer and amounts', async () => {
      await placeOrder();

      expect(eventsMock.publish).toHaveBeenCalledTimes(1);
      const [topic, key, event] = eventsMock.publish.mock.calls[0];
      expect(topic).toBe('order.created');
      expect(key).toBe('42');
      expect(event).toMatchObject({
        eventType: 'order.created',
        version: 1,
        eventId: expect.any(String),
        data: {
          id: 42,
          userId: 7,
          couponCode: 'SAVE10',
          subtotalCents: 3000,
          discountCents: 300,
          totalCents: 2700,
          itemCount: 3,
          items: [{ productId: 1, quantity: 3, lineTotalCents: 3000 }],
        },
      });
      // Published only once the transaction has finished.
      expect(eventsMock.publish.mock.invocationCallOrder[0]).toBeGreaterThan(
        tx.order.create.mock.invocationCallOrder[0],
      );
    });

    it('Kafka down → the order is still returned (no 500, no retried duplicate order)', async () => {
      const logError = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      eventsMock.publish.mockRejectedValue(new Error('broker down'));

      await expect(placeOrder()).resolves.toMatchObject({ id: 42 });
      expect(logError).toHaveBeenCalledWith(
        expect.stringContaining(
          'Order 42 saved, but publishing order.created failed',
        ),
      );
      logError.mockRestore();
    });

    it('a rejected order (rolled back) publishes nothing', async () => {
      tx.product.findMany.mockResolvedValue([]);

      await expect(
        service.create(7, { items: [{ productId: 9, quantity: 1 }] }, now),
      ).rejects.toThrow(NotFoundException);
      expect(eventsMock.publish).not.toHaveBeenCalled();
    });
  });
});
