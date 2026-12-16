# Coupons & Orders API

A backend for a small online shop, built with **NestJS + TypeScript**: products, coupons and orders, with **race-safe coupon usage** inside database transactions.

> **Status: work in progress.** Step 1 of 7 is done (products API). Auth, coupons and orders are next; see the roadmap below.

## Stack

| Part | Choice |
|---|---|
| Framework | NestJS 10, TypeScript |
| Database | PostgreSQL 16 (Docker Compose), Prisma ORM |
| Validation | class-validator DTOs + a global `ValidationPipe` |
| Responses | entity classes + `ClassSerializerInterceptor` |
| Docs | Swagger (OpenAPI) at `/docs` |
| Tests | Jest unit tests (services with a mocked Prisma); supertest e2e tests on a separate test database |

## Run it locally

Requirements: Node 20+, Docker.

```bash
git clone https://github.com/naderm1991/coupons-orders-api.git
cd coupons-orders-api
npm install
cp .env.example .env
docker compose up -d          # PostgreSQL on localhost:5432 (not exposed to the network)
npx prisma migrate deploy     # create the tables
npm run start:dev             # try http://localhost:3000/api/v1/products · Swagger: http://localhost:3000/docs
```

## Tests

```bash
npm test                      # unit tests (no database)
npm run test:e2e              # rebuilds the coupons_orders_test database, then runs e2e tests
npm run lint
```

## API (so far)

All routes are under **`/api/v1`**.

| Method | Path | Result |
|---|---|---|
| POST | `/api/v1/products` | 201 created, 400 invalid body |
| GET | `/api/v1/products` | 200 list |
| GET | `/api/v1/products/:id` | 200, 400 invalid id, 404 not found |
| PATCH | `/api/v1/products/:id` | 200, 400 (invalid id or body), 404 |
| DELETE | `/api/v1/products/:id` | 204, 400 invalid id, 404 |

Full request and response schemas: Swagger at `http://localhost:3000/docs`.

## Design notes

- **Money is stored as integers in minor units of the shop currency (USD)** (`priceCents: 4999` = 49.99 USD), never as floats, so totals and discounts don't drift. A formatted `price` string is added to responses for display only. Orders will snapshot the currency and every amount at checkout (step 4). `priceCents` assumes a 2-decimal currency (USD, SAR, EGP); currencies like JPY (0) or KWD (3) would need a minor-unit factor.
- **Versioned URLs** (`/api/v1`) with NestJS URI versioning: every route defaults to v1, so a breaking change can add `@Version('2')` to one route and serve `/api/v2/...` next to the unchanged `/api/v1/...`.
- **Validation and serialization are registered in `AppModule`** (`APP_PIPE`, `APP_INTERCEPTOR`), and the URL prefix in a shared `configureApp()`, so e2e tests run with exactly the same rules and URLs as the real app. `main.ts` only starts the app.
- **Bad input is a 400, never a 500**: DTOs reject `null` and numbers too big for the `INTEGER` columns, ids are checked by a `ParseIdPipe` (1 to 2,147,483,647), and a global `PrismaExceptionFilter` maps Prisma errors to HTTP: record not found → 404, duplicate unique value → 409, foreign key still in use → 409.
- **The database enforces the rules too**: `CHECK (stock >= 0)` and `CHECK ("priceCents" >= 0)`, and `name` is `VARCHAR(200)`, so writes that skip the API (scripts, or a later `stock - quantity` in orders) can't store invalid data.
- **Update and delete are one query each** (no "check, then write" race): two DELETEs at once give one 204 and one 404, tested.
- **E2e tests never touch development data**: they run against `coupons_orders_test`, which is rebuilt from the migrations before every run. `.env.test` overrides any `DATABASE_URL` already set in the shell, and a guard checks that the database name ends in `_test` **before** the reset and again before the tests.

## Roadmap

- [x] 1. Products CRUD, PostgreSQL + Prisma, Swagger, validation, unit + e2e tests
- [ ] 2. Auth: register / login with JWT, admin-only product changes
- [ ] 3. Coupons: percentage or fixed, minimum order total, usage limit, expiry (unit-tested rules)
- [ ] 4. Orders: stock check + coupon in one transaction; **two parallel orders on a coupon's last use → only one succeeds** (e2e test)
- [ ] 5. Consistent error format, request logging, config validation
- [ ] 6. GitHub Actions CI (lint + tests)
- [ ] 7. Deploy with a public Swagger URL

## Build guide

Every step from an empty folder to this project, with full file contents: [docs/build-guide.md](docs/build-guide.md).
