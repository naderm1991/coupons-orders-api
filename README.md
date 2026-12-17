# Coupons & Orders API

A backend for a small online shop, built with **NestJS + TypeScript**: products, coupons and orders, with **race-safe coupon usage** inside database transactions.

> **Status: work in progress.** Steps 1–4 of 7 are done (products API, auth, coupons, orders). Next: consistent errors and logging; see the roadmap below.

## Stack

| Part | Choice |
|---|---|
| Framework | NestJS 10, TypeScript |
| Database | PostgreSQL 16 (Docker Compose), Prisma ORM |
| Validation | class-validator DTOs + a global `ValidationPipe` |
| Responses | entity classes + `ClassSerializerInterceptor` |
| Auth | JWT (`@nestjs/jwt`), bcrypt password hashes, global guards |
| Events | Kafka (optional): `product.created` and `order.created` published with `@nestjs/microservices` `ClientKafka`, consumed with `@EventPattern` (order confirmation notifications) |
| Docs | Swagger (OpenAPI) at `/docs`, with an "Authorize" button for the token |
| Tests | Jest unit tests (services with a mocked Prisma); supertest e2e tests on a separate test database |

## Run it locally

Requirements: Node 20+, Docker.

```bash
git clone https://github.com/naderm1991/coupons-orders-api.git
cd coupons-orders-api
npm install
cp .env.example .env          # then set JWT_SECRET and ADMIN_PASSWORD
docker compose up -d          # PostgreSQL on localhost:5432 (not exposed to the network)
npx prisma migrate deploy     # create the tables
npx prisma db seed            # create the first admin (ADMIN_EMAIL / ADMIN_PASSWORD)
npm run start:dev             # try http://localhost:3000/api/v1/products · Swagger: http://localhost:3000/docs
```

### With Kafka events (optional)

```bash
docker compose --profile kafka up -d                 # PostgreSQL + Kafka on localhost:9092
KAFKA_BROKERS=localhost:9092 npm run start:dev       # or set KAFKA_BROKERS in .env
```

Create a product as admin (`POST /api/v1/products`) and the log shows both sides:

```
[KafkaEventPublisher] Published product.created (key 9)
[ProductEventsController] Received product.created for product 9 "Kafka test mug" (1999 cents) from partition 2, offset 0
```

Without `KAFKA_BROKERS` the app runs exactly as before and events are skipped.

## Tests

```bash
npm test                      # unit tests (no database)
npm run test:e2e              # rebuilds the coupons_orders_test database, then runs e2e tests
npm run lint
```

## API (so far)

All routes are under **`/api/v1`**.

Reading products is public. Creating, changing and deleting products needs an **admin** token: log in, then send `Authorization: Bearer <accessToken>` (in Swagger: **Authorize**). New accounts are normal users; the first admin comes from `npx prisma db seed`.

| Method | Path | Who | Result |
|---|---|---|---|
| POST | `/api/v1/auth/register` | anyone | 201 user (never the password hash), 400 invalid, 409 email taken |
| POST | `/api/v1/auth/login` | anyone | 200 `{ accessToken, tokenType, expiresIn }`, 401 wrong email or password |
| GET | `/api/v1/auth/me` | logged in | 200 current user, 401 missing/invalid/expired token |


| Method | Path | Result |
|---|---|---|
| POST | `/api/v1/products` (admin) | 201 created, 400 invalid body, 401, 403 |
| GET | `/api/v1/products` | 200 list |
| GET | `/api/v1/products/:id` | 200, 400 invalid id, 404 not found |
| PATCH | `/api/v1/products/:id` (admin) | 200, 400 (invalid id or body), 401, 403, 404 |
| DELETE | `/api/v1/products/:id` (admin) | 204, 400 invalid id, 401, 403, 404 |

| Method | Path | Who | Result |
|---|---|---|---|
| POST | `/api/v1/coupons` | admin | 201 coupon, 400 invalid, 409 code taken (any letter case) |
| GET | `/api/v1/coupons/:code` | admin | 200, 404 |
| POST | `/api/v1/coupons/:code/validate` | logged in | 200 discount preview, 404, 422 with `reason` |

| Method | Path | Who | Result |
|---|---|---|---|
| POST | `/api/v1/orders` | logged in | 201 order, 400 invalid body, 404 unknown product or coupon, 422 with `reason` (`OUT_OF_STOCK`, `ORDER_TOO_LARGE`, or a coupon reason) |
| GET | `/api/v1/orders` | logged in | 200 the caller's orders, newest first |
| GET | `/api/v1/orders/:id` | logged in | 200, 404 (also for another user's order) |

Order body: `{ "items": [{ "productId": 1, "quantity": 2 }], "couponCode": "SAVE10" }`. The client never sends prices; the server computes them.

Full request and response schemas: Swagger at `http://localhost:3000/docs`.

## Design notes

- **Money is stored as integers in minor units of the shop currency (USD)** (`priceCents: 4999` = 49.99 USD), never as floats, so totals and discounts don't drift. A formatted `price` string is added to responses for display only. Orders will snapshot the currency and every amount at checkout (step 4). `priceCents` assumes a 2-decimal currency (USD, SAR, EGP); currencies like JPY (0) or KWD (3) would need a minor-unit factor.
- **Versioned URLs** (`/api/v1`) with NestJS URI versioning: every route defaults to v1, so a breaking change can add `@Version('2')` to one route and serve `/api/v2/...` next to the unchanged `/api/v1/...`.
- **Validation and serialization are registered in `AppModule`** (`APP_PIPE`, `APP_INTERCEPTOR`), and the URL prefix in a shared `configureApp()`, so e2e tests run with exactly the same rules and URLs as the real app. `main.ts` only starts the app.
- **Bad input is a 400, never a 500**: DTOs reject `null` and numbers too big for the `INTEGER` columns, ids are checked by a `ParseIdPipe` (1 to 2,147,483,647), and a global `PrismaExceptionFilter` maps Prisma errors to HTTP: record not found → 404, duplicate unique value → 409, foreign key still in use → 409.
- **The database enforces the rules too**: `CHECK (stock >= 0)` and `CHECK ("priceCents" >= 0)`, and `name` is `VARCHAR(200)`, so writes that skip the API (scripts, or a later `stock - quantity` in orders) can't store invalid data.
- **Update and delete are one query each** (no "check, then write" race): two DELETEs at once give one 204 and one 404, tested.
- **Secure by default**: a global JWT guard protects every route; public ones are marked `@Public()`. A second global guard checks `@AdminOnly()` routes. **401** = no valid token, **403** = valid token but not an admin.
- **Passwords**: bcrypt hashes (cost 10); the hash is excluded from every response. Login returns the same 401 message for an unknown email and a wrong password, and both take about the same time, so it doesn't reveal which emails are registered. The user is loaded on every request, so deleting a user or removing admin rights takes effect immediately.
- **Brute-force protection**: `POST /auth/login` and `POST /auth/register` allow 5 requests per minute per IP (`AUTH_RATE_LIMIT`), then **429** with a `Retry-After` header (`@nestjs/throttler`). Counters are in memory; several app instances would need Redis storage.
- **Known limits** (out of scope here): register returns 409 for an existing email, so it can reveal which emails are registered (rate-limited, not hidden; the full fix needs email verification). Tokens can't be revoked before they expire (1 h); refresh tokens or a blocklist would fix that.
- **Config is checked at startup**: the app refuses to start without `DATABASE_URL` or with a `JWT_SECRET` shorter than 32 characters.
- **Kafka events are optional and never break a request.** `POST /products` saves the product, then publishes `product.created` keyed by the product id (one product's events stay in order on one partition). If Kafka fails after the save, the API still returns 201 and logs the error: a 500 would make the client retry and create a duplicate product. The cost is a lost event; the fix is a transactional outbox (save the event in the same DB transaction, publish it from a worker). Without `KAFKA_BROKERS` a no-op publisher is used, so tests and local runs don't need Kafka. The API's own consumer (`ProductEventsController`) is in the same process (a NestJS hybrid app); in a real system it would usually be another service.
- **Notifications: one built with Kafka, one deliberately without.** *Order confirmation* ("Order #42 confirmed … You saved $9.99 with SAVE10") is personal: `POST /orders` publishes `order.created` **after the transaction commits**, and a consumer (`OrderEventsController`) writes one row for the buyer. It is idempotent (unique `userId + eventId`, `INSERT … ON CONFLICT DO NOTHING`), so a redelivered event creates nothing. *"You have N new products"* is the same for everyone, so nothing is stored per customer: it is counted on read (in-stock products created after `User.newProductsSeenAt`), so a new product costs 0 writes however many customers there are. Walkthrough and diagrams: [docs/kafka-consumer-notifications.md](docs/kafka-consumer-notifications.md).
- **Coupon rules are pure functions** (`checkCoupon(coupon, subtotal, now)`): no database or clock inside, so every rule is unit-tested with plain objects, and the preview and orders share them. Percent discounts round **down** to a whole cent; fixed discounts never exceed the subtotal. A rejected coupon is a **422** with a stable `reason` (`INACTIVE`, `EXPIRED`, `USAGE_LIMIT_REACHED`, `MIN_ORDER_NOT_MET`).
- **An order is one database transaction**: load products → price the lines → check the coupon → take stock → take one coupon use → save the order. Any failure rolls back all of it.
- **Race-safe stock and coupon limits.** Reads can't prevent overselling (two orders both read "1 left"). The writes are conditional UPDATEs that only match while there is something left:
  ```sql
  UPDATE "Product" SET stock = stock - $qty WHERE id = $id AND stock >= $qty;
  UPDATE "Coupon"  SET "usedCount" = "usedCount" + 1
   WHERE id = $id AND ("usageLimit" IS NULL OR "usedCount" < "usageLimit");
  ```
  Postgres locks the row; the second order waits, re-checks the WHERE on the new row, updates 0 rows and gets a 422, and its transaction rolls back (including stock it already took). CHECK constraints (`stock >= 0`, `usedCount <= usageLimit`) are the safety net. Tested end to end: **2 parallel orders on a coupon's last use → one 201, one 422**; 5 parallel orders for the last item → one 201.
- **No deadlocks**: every order locks its products in ascending id order, then the coupon, so two orders never wait on each other in a circle.
- **Orders are snapshots**: product name, unit price, coupon code, currency and every amount are copied at checkout, so a later price change never changes a past order. The database checks that the math adds up (`lineTotal = unitPrice × quantity`, `total = subtotal − discount`, `0 ≤ discount ≤ subtotal`). A product that was ordered can't be deleted (409).
- **E2e tests never touch development data**: they run against `coupons_orders_test`, which is rebuilt from the migrations before every run. `.env.test` overrides any `DATABASE_URL` already set in the shell, and a guard checks that the database name ends in `_test` **before** the reset and again before the tests.

## Roadmap

- [x] 1. Products CRUD, PostgreSQL + Prisma, Swagger, validation, unit + e2e tests
- [x] 2. Auth: register / login with JWT, admin-only product changes
- [x] 3. Coupons: percentage or fixed, minimum order total, usage limit, expiry (unit-tested rules)
- [x] 4. Orders: stock check + coupon in one transaction; **two parallel orders on a coupon's last use → only one succeeds** (e2e test)
- [ ] 5. Consistent error format, request logging, config validation
- [ ] 6. GitHub Actions CI (lint + tests)
- [ ] 7. Deploy with a public Swagger URL

## Build guide

How the project was built, step by step (commands, files and the reasons behind each choice): [docs/build-guide.md](docs/build-guide.md).
