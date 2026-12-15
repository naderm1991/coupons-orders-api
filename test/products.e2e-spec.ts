import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';

// Builds the app from AppModule only (main.ts is NOT run), so these tests prove
// that global validation and serialization come from AppModule.
describe('Products (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects an invalid body with 400 (global ValidationPipe)', async () => {
    const res = await request(app.getHttpServer())
      .post('/products')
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

  it('returns 404 for a missing product', async () => {
    await request(app.getHttpServer()).get('/products/999999').expect(404);
  });

  it('creates a product with default stock 0 and a computed price (global ClassSerializerInterceptor)', async () => {
    const created = await request(app.getHttpServer())
      .post('/products')
      .send({ name: 'Test pen', priceCents: 250 })
      .expect(201);

    expect(created.body).toMatchObject({
      name: 'Test pen',
      priceCents: 250,
      stock: 0,
      price: '2.50',
    });

    const fetched = await request(app.getHttpServer())
      .get(`/products/${created.body.id}`)
      .expect(200);

    expect(fetched.body.price).toBe('2.50');
  });
});
