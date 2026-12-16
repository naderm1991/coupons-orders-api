import { INestApplication } from '@nestjs/common';
import { DiscountType } from '@prisma/client';
import * as request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, loginAs } from './helpers';

// Orders on the real test database: the transaction, the conditional UPDATEs and the races.
// Products and coupons are created straight in the database to keep each test short.
describe('Orders (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let user: { Authorization: string };
  let otherUser: { Authorization: string };
  let admin: { Authorization: string };

  const newProduct = (priceCents: number, stock: number) =>
    prisma.product.create({
      data: { name: `Product ${Date.now()}`, priceCents, stock },
    });

  const newCoupon = (data: {
    type?: DiscountType;
    value?: number;
    usageLimit?: number;
    minOrderCents?: number;
  }) =>
    prisma.coupon.create({
      data: {
        code: `ORDER-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
        type: DiscountType.PERCENTAGE,
        value: 10,
        ...data,
      },
    });

  const placeOrder = (auth: { Authorization: string }, body: object) =>
    request(app.getHttpServer()).post('/api/v1/orders').set(auth).send(body);

  const stockOf = async (id: number) =>
    (await prisma.product.findUniqueOrThrow({ where: { id } })).stock;
  const usedCountOf = async (id: number) =>
    (await prisma.coupon.findUniqueOrThrow({ where: { id } })).usedCount;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    user = await loginAs(app, { isAdmin: false });
    otherUser = await loginAs(app, { isAdmin: false });
    admin = await loginAs(app, { isAdmin: true });
  });

  afterAll(async () => {
    await app.close();
  });

  it('places an order: server-side prices, coupon discount, stock and coupon use taken', async () => {
    const mug = await newProduct(4999, 10);
    const tea = await newProduct(350, 5);
    const coupon = await newCoupon({ value: 10, usageLimit: 5 });

    const res = await placeOrder(user, {
      items: [
        { productId: tea.id, quantity: 3 },
        { productId: mug.id, quantity: 2 },
      ],
      couponCode: coupon.code.toLowerCase(),
    }).expect(201);

    expect(res.body).toMatchObject({
      couponCode: coupon.code,
      currency: 'USD',
      subtotalCents: 9998 + 1050,
      discountCents: 1104, // 10% of 11048 = 1104.8 → 1104
      totalCents: 11048 - 1104,
      items: [
        {
          productId: mug.id,
          unitPriceCents: 4999,
          quantity: 2,
          lineTotalCents: 9998,
        },
        {
          productId: tea.id,
          unitPriceCents: 350,
          quantity: 3,
          lineTotalCents: 1050,
        },
      ],
    });
    expect(res.body).not.toHaveProperty('couponId');
    expect(await stockOf(mug.id)).toBe(8);
    expect(await stockOf(tea.id)).toBe(2);
    expect(await usedCountOf(coupon.id)).toBe(1);
  });

  it('keeps the price paid even after the product price changes (snapshot)', async () => {
    const mug = await newProduct(1000, 5);
    const order = await placeOrder(user, {
      items: [{ productId: mug.id, quantity: 1 }],
    }).expect(201);

    await prisma.product.update({
      where: { id: mug.id },
      data: { priceCents: 9999 },
    });

    const res = await request(app.getHttpServer())
      .get(`/api/v1/orders/${order.body.id}`)
      .set(user)
      .expect(200);
    expect(res.body.items[0].unitPriceCents).toBe(1000);
    expect(res.body.totalCents).toBe(1000);
  });

  it('shows users only their own orders (someone else’s id → 404), and needs a token', async () => {
    const mug = await newProduct(500, 5);
    const mine = await placeOrder(user, {
      items: [{ productId: mug.id, quantity: 1 }],
    }).expect(201);
    const server = app.getHttpServer();

    const list = await request(server)
      .get('/api/v1/orders')
      .set(otherUser)
      .expect(200);
    expect(list.body.map((o: { id: number }) => o.id)).not.toContain(
      mine.body.id,
    );

    const own = await request(server)
      .get('/api/v1/orders')
      .set(user)
      .expect(200);
    expect(own.body[0].id).toBe(mine.body.id); // newest first

    await request(server)
      .get(`/api/v1/orders/${mine.body.id}`)
      .set(otherUser)
      .expect(404);
    await request(server).get('/api/v1/orders').expect(401);
    await placeOrder({ Authorization: '' }, { items: [] }).expect(401);
  });

  it('returns 400 for bad bodies, including fields the client must not send (prices)', async () => {
    const cases: [object, string][] = [
      [{ items: [] }, 'items must contain at least 1 elements'],
      [
        {
          items: [
            { productId: 1, quantity: 1 },
            { productId: 1, quantity: 2 },
          ],
        },
        'items must not contain the same productId twice',
      ],
      [
        { items: [{ productId: 1, quantity: 0 }] },
        'items.0.quantity must not be less than 1',
      ],
      [
        { items: [{ productId: 1, quantity: 1, priceCents: 1 }] },
        'items.0.property priceCents should not exist',
      ],
      [
        { items: [{ productId: 1, quantity: 1 }], couponCode: null },
        'couponCode must be 3–50 letters, digits, "-" or "_"',
      ],
      [
        { items: [{ productId: 1, quantity: 1 }], totalCents: 1 },
        'property totalCents should not exist',
      ],
    ];

    for (const [body, message] of cases) {
      const res = await placeOrder(user, body).expect(400);
      expect(res.body.message).toContain(message);
    }
  });

  it('returns 404 for an unknown product or coupon, and changes nothing', async () => {
    const mug = await newProduct(500, 5);

    await placeOrder(user, {
      items: [
        { productId: mug.id, quantity: 1 },
        { productId: 2_000_000_000, quantity: 1 },
      ],
    }).expect(404);
    await placeOrder(user, {
      items: [{ productId: mug.id, quantity: 1 }],
      couponCode: 'NO-SUCH-COUPON',
    }).expect(404);

    expect(await stockOf(mug.id)).toBe(5);
  });

  it('returns 422 with a reason: OUT_OF_STOCK, or the coupon’s own reason', async () => {
    const mug = await newProduct(500, 2);
    const coupon = await newCoupon({ minOrderCents: 5000 });

    const stock = await placeOrder(user, {
      items: [{ productId: mug.id, quantity: 3 }],
    }).expect(422);
    expect(stock.body).toMatchObject({
      statusCode: 422,
      reason: 'OUT_OF_STOCK',
      message: `Only 2 of product ${mug.id} left`,
    });

    const minimum = await placeOrder(user, {
      items: [{ productId: mug.id, quantity: 1 }],
      couponCode: coupon.code,
    }).expect(422);
    expect(minimum.body.reason).toBe('MIN_ORDER_NOT_MET');

    expect(await stockOf(mug.id)).toBe(2);
    expect(await usedCountOf(coupon.id)).toBe(0);
  });

  // The test the whole project is about.
  it('two parallel orders on a coupon’s LAST use → exactly one succeeds; the loser’s stock is rolled back', async () => {
    const mug = await newProduct(1000, 10);
    const coupon = await newCoupon({ value: 10, usageLimit: 1 });
    const body = {
      items: [{ productId: mug.id, quantity: 1 }],
      couponCode: coupon.code,
    };

    // Both requests read "0 of 1 used" and pass checkCoupon. Only one conditional UPDATE
    // can raise usedCount; the other matches 0 rows and its whole transaction rolls back.
    const results = await Promise.all([
      placeOrder(user, body),
      placeOrder(otherUser, body),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
    const loser = results.find((r) => r.status === 422)!;
    expect(loser.body.reason).toBe('USAGE_LIMIT_REACHED');

    expect(await usedCountOf(coupon.id)).toBe(1);
    expect(await prisma.order.count({ where: { couponId: coupon.id } })).toBe(
      1,
    );
    // The loser took stock BEFORE its coupon claim failed; the rollback gave it back.
    expect(await stockOf(mug.id)).toBe(9);
  });

  it('five parallel orders for the last item in stock → one succeeds, stock ends at 0', async () => {
    const mug = await newProduct(1000, 1);
    const body = { items: [{ productId: mug.id, quantity: 1 }] };

    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        placeOrder(i % 2 ? user : otherUser, body),
      ),
    );

    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 422, 422, 422, 422]);
    expect(
      results.filter((r) => r.status === 422).map((r) => r.body.reason),
    ).toEqual(Array(4).fill('OUT_OF_STOCK'));
    expect(await stockOf(mug.id)).toBe(0);
  });

  it('refuses to delete a product that is in an order (409, not 500)', async () => {
    const mug = await newProduct(1000, 5);
    await placeOrder(user, {
      items: [{ productId: mug.id, quantity: 1 }],
    }).expect(201);

    await request(app.getHttpServer())
      .delete(`/api/v1/products/${mug.id}`)
      .set(admin)
      .expect(409);
  });
});
