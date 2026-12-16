import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { createTestApp, loginAs } from './helpers';

describe('Auth (e2e)', () => {
  let app: INestApplication;
  const email = `jane-${Date.now()}@example.com`;
  const password = 'correct-horse-battery';

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('register', () => {
    it('creates a normal user → 201, without passwordHash in the response', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ email: email.toUpperCase(), password })
        .expect(201);

      expect(res.body).toMatchObject({ email, isAdmin: false });
      expect(res.body).not.toHaveProperty('passwordHash');
    });

    it('same email again (any case) → 409', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ email, password })
        .expect(409);

      expect(res.body.message).toMatch(/already exists/);
    });

    it.each([
      ['invalid email', { email: 'not-an-email', password }],
      ['short password', { email: 'x@example.com', password: 'short' }],
      [
        'trying to become admin',
        { email: 'y@example.com', password, isAdmin: true },
      ],
    ])('%s → 400', async (_, body) => {
      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(body)
        .expect(400);
    });
  });

  describe('login', () => {
    it('correct password → 200 with a Bearer token', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password })
        .expect(200);

      expect(res.body).toMatchObject({ tokenType: 'Bearer', expiresIn: '1h' });
      expect(typeof res.body.accessToken).toBe('string');
    });

    it.each([
      ['wrong password', { email, password: 'wrong-password' }],
      ['unknown email', { email: 'nobody@example.com', password }],
    ])('%s → 401 with the same message', async (_, body) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send(body)
        .expect(401);

      expect(res.body.message).toBe('Invalid email or password');
    });
  });

  describe('GET /auth/me (protected)', () => {
    it('no token → 401', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .expect(401);
      expect(res.body.message).toBe('Missing access token');
    });

    it('garbage token → 401', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer not.a.real.token')
        .expect(401);
    });

    it('expired token → 401', async () => {
      const expired = await app
        .get(JwtService)
        .signAsync({ sub: 1 }, { expiresIn: '-10s' });

      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${expired}`)
        .expect(401);
    });

    it('token signed with another secret → 401', async () => {
      const forged = await app
        .get(JwtService)
        .signAsync({ sub: 1 }, { secret: 'attacker-secret-attacker-secret!!' });

      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${forged}`)
        .expect(401);
    });

    it('valid token → 200 with the user', async () => {
      const auth = await loginAs(app, { isAdmin: false });

      const res = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set(auth)
        .expect(200);

      expect(res.body).toMatchObject({ isAdmin: false });
      expect(res.body).not.toHaveProperty('passwordHash');
    });
  });
});
