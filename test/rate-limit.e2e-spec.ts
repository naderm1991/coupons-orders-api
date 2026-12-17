import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { createTestApp } from './helpers';

// Brute-force protection on login and register (ThrottlerGuard in AuthController).
// .env.test sets AUTH_RATE_LIMIT=20, so request 21 within a minute must be refused.
// Own spec file = own app = fresh counters, so other tests can't affect it.
describe('Rate limit on auth (e2e)', () => {
  let app: INestApplication;
  const LIMIT = Number(process.env.AUTH_RATE_LIMIT);

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('login: the first LIMIT wrong passwords get 401, the next one gets 429', async () => {
    const tryLogin = () =>
      request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'victim@example.com', password: 'guess-123' });

    for (let i = 0; i < LIMIT; i++) {
      await tryLogin().expect(401); // normal "wrong password"
    }

    const blocked = await tryLogin().expect(429);
    expect(blocked.body.message).toBe(
      'Too many attempts. Try again in a minute.',
    );
    expect(blocked.headers['retry-after']).toBeDefined(); // tells the client when to try again
  });

  it('register has its own counter (not blocked by the login attempts)', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `fresh-${Date.now()}@example.com`,
        password: 'long-enough-1',
      })
      .expect(201);
  });

  it('other routes are not rate-limited', async () => {
    for (let i = 0; i < LIMIT + 5; i++) {
      await request(app.getHttpServer()).get('/api/v1/products').expect(200);
    }
  });
});
