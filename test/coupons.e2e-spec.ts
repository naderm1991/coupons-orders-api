import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { createTestApp, loginAs } from './helpers';

// The whole stack on the test database: DTO validation, guards, service, rules,
// the global Prisma filter (409) and the 422 rejection shape.
describe('Coupons (e2e)', () => {
  let app: INestApplication;
  let admin: { Authorization: string };
  let user: { Authorization: string };

  // Unique codes per run, so tests never collide with each other.
  const code = (name: string) => `${name}-${Date.now()}`;

  beforeAll(async () => {
    app = await createTestApp();
    admin = await loginAs(app, { isAdmin: true });
    user = await loginAs(app, { isAdmin: false });
  });

  afterAll(async () => {
    await app.close();
  });

  it('lets an admin create a coupon, saved in uppercase with defaults', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/coupons')
      .set(admin)
      .send({ code: code('save10'), type: 'PERCENTAGE', value: 10 })
      .expect(201);

    expect(res.body).toMatchObject({
      code: expect.stringMatching(/^SAVE10-\d+$/),
      type: 'PERCENTAGE',
      value: 10,
      minOrderCents: 0,
      usageLimit: null,
      usedCount: 0,
      expiresAt: null,
      isActive: true,
    });
  });

  it('refuses coupon creation for a normal user (403) and without a token (401)', async () => {
    const body = { code: code('NOPE'), type: 'FIXED', value: 500 };
    await request(app.getHttpServer())
      .post('/api/v1/coupons')
      .set(user)
      .send(body)
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/coupons')
      .send(body)
      .expect(401);
  });

  it('returns 409 for a duplicate code, whatever the letter case', async () => {
    const c = code('DUP');
    const server = app.getHttpServer();
    await request(server)
      .post('/api/v1/coupons')
      .set(admin)
      .send({ code: c, type: 'FIXED', value: 500 })
      .expect(201);
    await request(server)
      .post('/api/v1/coupons')
      .set(admin)
      .send({ code: c.toLowerCase(), type: 'FIXED', value: 500 })
      .expect(409);
  });

  it('returns 400 for bad input: field rules (DTO) and two-field rules (service)', async () => {
    const server = app.getHttpServer();
    const bad = await request(server)
      .post('/api/v1/coupons')
      .set(admin)
      .send({ code: 'a b', type: 'HALF', value: 0, usageLimit: null })
      .expect(400);
    expect(bad.body.message).toEqual(
      expect.arrayContaining([
        'code must be 3–50 letters, digits, "-" or "_"',
        'type must be one of the following values: PERCENTAGE, FIXED',
        'value must not be less than 1',
        'usageLimit must be an integer number',
      ]),
    );

    const over100 = await request(server)
      .post('/api/v1/coupons')
      .set(admin)
      .send({ code: code('OVER'), type: 'PERCENTAGE', value: 150 })
      .expect(400);
    expect(over100.body.message).toEqual([
      'value must not be greater than 100 for a PERCENTAGE coupon',
    ]);
  });

  describe('POST /coupons/:code/validate', () => {
    let save10: string;

    beforeAll(async () => {
      save10 = code('SAVE10');
      await request(app.getHttpServer())
        .post('/api/v1/coupons')
        .set(admin)
        .send({
          code: save10,
          type: 'PERCENTAGE',
          value: 10,
          minOrderCents: 5000,
        })
        .expect(201);
    });

    it('previews the discount for a logged-in user (code in any letter case)', async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/coupons/${save10.toLowerCase()}/validate`)
        .set(user)
        .send({ subtotalCents: 12345 })
        .expect(200);

      // 10% of 12345 = 1234.5 → rounded down to 1234
      expect(res.body).toEqual({
        code: save10,
        subtotalCents: 12345,
        discountCents: 1234,
        totalCents: 11111,
      });
    });

    it('returns 422 with a reason when a rule fails', async () => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/coupons/${save10}/validate`)
        .set(user)
        .send({ subtotalCents: 4999 })
        .expect(422);

      expect(res.body).toMatchObject({
        statusCode: 422,
        reason: 'MIN_ORDER_NOT_MET',
      });
    });

    it('returns 404 for an unknown code and 401 without a token', async () => {
      const server = app.getHttpServer();
      await request(server)
        .post('/api/v1/coupons/NO-SUCH-CODE/validate')
        .set(user)
        .send({ subtotalCents: 1000 })
        .expect(404);
      await request(server)
        .post(`/api/v1/coupons/${save10}/validate`)
        .send({ subtotalCents: 1000 })
        .expect(401);
    });

    it('hides coupon details from normal users (GET is admin-only)', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/coupons/${save10}`)
        .set(user)
        .expect(403);
      await request(app.getHttpServer())
        .get(`/api/v1/coupons/${save10}`)
        .set(admin)
        .expect(200);
    });
  });
});
