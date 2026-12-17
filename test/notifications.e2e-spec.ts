import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import * as request from 'supertest';
import { orderCreatedEvent } from '../src/events/order-created.event';
import { OrderEventsController } from '../src/orders/order-events.controller';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, loginAs } from './helpers';

// Notifications on the real test database.
// Kafka is off in tests (no KAFKA_BROKERS), so the order.created consumer is called
// the way Nest would call it when the message arrives.
describe('Notifications (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let consumer: OrderEventsController;
  let buyer: { Authorization: string };
  let otherUser: { Authorization: string };

  const context = {
    getPartition: () => 0,
    getMessage: () => ({ offset: '0' }),
  } as never;

  const api = () => request(app.getHttpServer());

  const newProduct = (stock = 10, priceCents = 4999) =>
    prisma.product.create({
      data: { name: `Mug ${randomUUID()}`, priceCents, stock },
    });

  // Places a real order through the API, then builds the event the API would publish.
  const placeOrder = async () => {
    const product = await newProduct();
    const res = await api()
      .post('/api/v1/orders')
      .set(buyer)
      .send({ items: [{ productId: product.id, quantity: 2 }] })
      .expect(201);
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: res.body.id },
      include: { items: true },
    });
    return orderCreatedEvent(order);
  };

  const notificationsOf = (auth: { Authorization: string }) =>
    api()
      .get('/api/v1/notifications')
      .set(auth)
      .expect(200)
      .then((res) => res.body as Record<string, unknown>[]);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    consumer = app.get(OrderEventsController);
    buyer = await loginAs(app, { isAdmin: false });
    otherUser = await loginAs(app, { isAdmin: false });
  });

  afterAll(async () => {
    await app.close();
  });

  describe('order confirmation (order.created consumer)', () => {
    it('the buyer gets "Order #N confirmed"', async () => {
      const event = await placeOrder();

      await consumer.handleOrderCreated(event, context);

      const [latest] = await notificationsOf(buyer);
      expect(latest).toMatchObject({
        type: 'ORDER_CONFIRMED',
        orderId: event.data.id,
        message: `Order #${event.data.id} confirmed: 2 items, total $99.98.`,
        readAt: null,
      });
      expect(latest).not.toHaveProperty('userId');
      expect(latest).not.toHaveProperty('eventId');
    });

    it('nobody else sees it', async () => {
      const event = await placeOrder();
      await consumer.handleOrderCreated(event, context);

      const theirs = await notificationsOf(otherUser);
      expect(theirs.some((n) => n.orderId === event.data.id)).toBe(false);
    });

    it('the same event delivered twice creates one notification (idempotent consumer)', async () => {
      const event = await placeOrder();

      await consumer.handleOrderCreated(event, context);
      await consumer.handleOrderCreated(event, context); // Kafka redelivery

      const forThisOrder = (await notificationsOf(buyer)).filter(
        (n) => n.orderId === event.data.id,
      );
      expect(forThisOrder).toHaveLength(1);
    });

    it('needs a token', async () => {
      await api().get('/api/v1/notifications').expect(401);
    });
  });

  describe('"You have N new products" (counted on read)', () => {
    const summaryOf = (auth: { Authorization: string }) =>
      api()
        .get('/api/v1/notifications/new-products')
        .set(auth)
        .expect(200)
        .then(
          (res) =>
            res.body as {
              count: number;
              latest: { id: number; price: string }[];
            },
        );

    it('a new customer starts at 0', async () => {
      const newcomer = await loginAs(app, { isAdmin: false });

      expect((await summaryOf(newcomer)).count).toBe(0);
    });

    it('counts in-stock products added since the customer last looked, newest first', async () => {
      const customer = await loginAs(app, { isAdmin: false });
      const first = await newProduct();
      const second = await newProduct();
      await newProduct(0); // out of stock: not counted

      const summary = await summaryOf(customer);

      expect(summary.count).toBe(2);
      expect(summary.latest.map((p) => p.id)).toEqual([second.id, first.id]);
      expect(summary.latest[0].price).toBe('49.99'); // full product shape
    });

    it('opening New Arrivals resets the counter; later products count again', async () => {
      const customer = await loginAs(app, { isAdmin: false });
      await newProduct();
      expect((await summaryOf(customer)).count).toBe(1);

      await api()
        .post('/api/v1/notifications/new-products/seen')
        .set(customer)
        .expect(204);
      expect((await summaryOf(customer)).count).toBe(0);

      await newProduct();
      expect((await summaryOf(customer)).count).toBe(1);
    });

    it('creating a product writes no notification rows', async () => {
      const before = await prisma.notification.count();
      await newProduct();

      expect(await prisma.notification.count()).toBe(before);
    });

    it('needs a token', async () => {
      await api().get('/api/v1/notifications/new-products').expect(401);
      await api().post('/api/v1/notifications/new-products/seen').expect(401);
    });
  });
});
