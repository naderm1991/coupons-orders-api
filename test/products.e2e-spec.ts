import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, loginAs } from './helpers';

// Builds the app from AppModule (main.ts is NOT run) + configureApp (URL prefix + versioning),
// so these tests prove global validation, serialization and guards come from AppModule.
// Reading products is public; creating, changing and deleting need an admin token.
describe('Products (e2e)', () => {
  let app: INestApplication;

  let admin: { Authorization: string }; // header for admin-only routes

  beforeAll(async () => {
    app = await createTestApp();
    admin = await loginAs(app, { isAdmin: true });
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects an invalid body with 400 (global ValidationPipe)', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set(admin)
      .send({ name: '', priceCents: 49.99, hack: 1 })
      .expect(400);

    expect(res.body.message).toEqual(
      expect.arrayContaining([
        'property hack should not exist',
        'name should not be empty',
        'priceCents must be an integer number',
      ]),
    );
  });

  it('serves routes only under /api/v1 (old and unversioned paths are 404)', async () => {
    const server = app.getHttpServer();
    await request(server).get('/api/v1/products').expect(200);
    await request(server).get('/products').expect(404);
    await request(server).get('/api/products').expect(404);
  });

  it('returns 404 for a missing product', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/products/999999')
      .expect(404);
  });

  it('creates a product with default stock 0 and a computed price (global ClassSerializerInterceptor)', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set(admin)
      .send({ name: 'Test pen', priceCents: 250 })
      .expect(201);

    expect(created.body).toMatchObject({
      name: 'Test pen',
      priceCents: 250,
      stock: 0,
      price: '2.50',
    });

    const fetched = await request(app.getHttpServer())
      .get(`/api/v1/products/${created.body.id}`)
      .expect(200);

    expect(fetched.body.price).toBe('2.50');
  });
  describe('bad input is a 400, never a 500', () => {
    it.each([
      ['null name', { name: null, priceCents: 100 }],
      ['null stock', { name: 'Pen', priceCents: 100, stock: null }],
      [
        'price too big for the column',
        { name: 'X', priceCents: 3_000_000_000 },
      ],
      [
        'stock too big for the column',
        { name: 'X', priceCents: 1, stock: 1e12 },
      ],
      ['name over 200 characters', { name: 'a'.repeat(201), priceCents: 1 }],
    ])('POST with %s → 400', async (_, body) => {
      await request(app.getHttpServer())
        .post('/api/v1/products')
        .set(admin)
        .send(body)
        .expect(400);
    });

    it.each(['0', 'abc', '99999999999'])(
      'GET with id "%s" → 400',
      async (id) => {
        await request(app.getHttpServer())
          .get(`/api/v1/products/${id}`)
          .expect(400);
      },
    );

    it('PATCH with {"name": null} → 400', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/products/1')
        .set(admin)
        .send({ name: null })
        .expect(400);
    });
  });

  describe('update and delete', () => {
    let id: number;

    beforeAll(async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/products')
        .set(admin)
        .send({ name: 'Mug to change', priceCents: 1000, stock: 3 })
        .expect(201);
      id = res.body.id;
    });

    it('PATCH changes only the sent fields → 200', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/products/${id}`)
        .set(admin)
        .send({ stock: 12 })
        .expect(200);

      expect(res.body).toMatchObject({
        id,
        name: 'Mug to change',
        priceCents: 1000,
        stock: 12,
        price: '10.00',
      });
    });

    it('PATCH a missing product → 404 (Prisma P2025 via the global filter)', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/products/999999')
        .set(admin)
        .send({ stock: 1 })
        .expect(404);

      expect(res.body.message).toBe('Product not found');
    });

    it('DELETE → 204, then the product is gone (404)', async () => {
      await request(app.getHttpServer())
        .delete(`/api/v1/products/${id}`)
        .set(admin)
        .expect(204);
      await request(app.getHttpServer())
        .get(`/api/v1/products/${id}`)
        .expect(404);
    });

    it('DELETE a missing product → 404, not 500', async () => {
      await request(app.getHttpServer())
        .delete(`/api/v1/products/${id}`)
        .set(admin)
        .expect(404);
    });

    it('two DELETEs at the same time → one 204 and one 404 (no 500)', async () => {
      const created = await request(app.getHttpServer())
        .post('/api/v1/products')
        .set(admin)
        .send({ name: 'Race mug', priceCents: 500 })
        .expect(201);
      const url = `/api/v1/products/${created.body.id}`;

      const statuses = (
        await Promise.all([
          request(app.getHttpServer()).delete(url).set(admin),
          request(app.getHttpServer()).delete(url).set(admin),
        ])
      )
        .map((res) => res.status)
        .sort();

      expect(statuses).toEqual([204, 404]);
    });
  });

  it('the database itself refuses negative stock (CHECK constraint)', async () => {
    const prisma = app.get(PrismaService);
    const product = await prisma.product.create({
      data: { name: 'Check test', priceCents: 100 },
    });

    // Skips the DTO on purpose: goes straight to the database.
    await expect(
      prisma.product.update({
        where: { id: product.id },
        data: { stock: { decrement: 1 } },
      }),
    ).rejects.toThrow(/Product_stock_non_negative/);
  });
  describe('who may do what', () => {
    it('anyone can read products (no token) → 200', async () => {
      await request(app.getHttpServer()).get('/api/v1/products').expect(200);
    });

    it('create without a token → 401', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/products')
        .send({ name: 'Nope', priceCents: 100 })
        .expect(401);
    });

    it('create as a normal user → 403', async () => {
      const user = await loginAs(app, { isAdmin: false });

      const res = await request(app.getHttpServer())
        .post('/api/v1/products')
        .set(user)
        .send({ name: 'Nope', priceCents: 100 })
        .expect(403);
      expect(res.body.message).toBe('Admin access required');
    });

    it('PATCH and DELETE as a normal user → 403', async () => {
      const user = await loginAs(app, { isAdmin: false });

      await request(app.getHttpServer())
        .patch('/api/v1/products/1')
        .set(user)
        .send({ stock: 1 })
        .expect(403);
      await request(app.getHttpServer())
        .delete('/api/v1/products/1')
        .set(user)
        .expect(403);
    });
  });
});
