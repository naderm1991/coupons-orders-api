import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';

// Builds the app like main.ts does (AppModule + configureApp), without listening on a port.
export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

// Creates a user straight in the database (the API can't create admins),
// logs in through the real endpoint, and returns a ready-to-use auth header.
export async function loginAs(
  app: INestApplication,
  options: { isAdmin: boolean },
): Promise<{ Authorization: string }> {
  const email = `${options.isAdmin ? 'admin' : 'user'}-${Date.now()}-${Math.random()}@example.com`;
  const password = 'test-password-123';

  await app.get(PrismaService).user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(password, 4), // low cost: fast tests
      isAdmin: options.isAdmin,
    },
  });

  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ email, password })
    .expect(200);

  return { Authorization: `Bearer ${res.body.accessToken}` };
}
