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
| Tests | Jest + supertest e2e tests on a separate test database; unit tests for business rules come with coupons (step 3) |

## Run it locally

Requirements: Node 20+, Docker.

```bash
git clone https://github.com/naderm1991/coupons-orders-api.git
cd coupons-orders-api
npm install
cp .env.example .env
docker compose up -d          # PostgreSQL on localhost:5432
npx prisma migrate deploy     # create the tables
npm run start:dev             # http://localhost:3000/docs
```

## Tests

```bash
npm test                      # unit tests (no database)
npm run test:e2e              # rebuilds the coupons_orders_test database, then runs e2e tests
npm run lint
```

## API (so far)

| Method | Path | Result |
|---|---|---|
| POST | `/products` | 201 created, 400 invalid body |
| GET | `/products` | 200 list |
| GET | `/products/:id` | 200, 404 not found |
| PATCH | `/products/:id` | 200, 400, 404 |
| DELETE | `/products/:id` | 204, 404 |

Full request and response schemas: Swagger at `http://localhost:3000/docs`.

## Design notes

- **Money is stored as integer cents** (`priceCents: 4999` = 49.99), never as floats, so totals and discounts don't drift. A formatted `price` string is added to responses for display only.
- **Validation and serialization are registered in `AppModule`** (`APP_PIPE`, `APP_INTERCEPTOR`), not in `main.ts`, so e2e tests run with exactly the same rules as the real app.
- **E2e tests never touch development data**: they run against `coupons_orders_test`, which is rebuilt from the migrations before every run, and a guard refuses to run if the database name doesn't end in `_test`.

## Roadmap

- [x] 1. Products CRUD, PostgreSQL + Prisma, Swagger, validation, e2e tests
- [ ] 2. Auth: register / login with JWT, admin-only product changes
- [ ] 3. Coupons: percentage or fixed, minimum order total, usage limit, expiry (unit-tested rules)
- [ ] 4. Orders: stock check + coupon in one transaction; **two parallel orders on a coupon's last use → only one succeeds** (e2e test)
- [ ] 5. Consistent error format, request logging, config validation
- [ ] 6. GitHub Actions CI (lint + tests)
- [ ] 7. Deploy with a public Swagger URL

## Build guide

Every step from an empty folder to this project, with full file contents: [docs/build-guide.md](docs/build-guide.md).
