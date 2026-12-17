# Build guide

How this project was built, step by step: the commands, which files each step adds, and why. The code itself is linked, not copied: open the linked files to see it.

| Part | Steps | What you get |
|---|---|---|
| [1. Setup](#part-1-setup) | 1–4 | NestJS starter, git, Postgres in Docker, Prisma |
| [2. Products API](#part-2-products-api) | 5–9 | CRUD, validation, response shaping, Swagger, `/api/v1` |
| [3. Tests](#part-3-tests) | 10–11 | unit tests with mocks, e2e tests on a separate test database |
| [4. Hardening](#part-4-hardening) | 12 | bad input → 400 (never 500), global Prisma error filter, database constraints |
| [5. Auth](#part-5-auth) | 13–17 | users, register / login with JWT, global guards, admin-only writes |
| [6. Kafka events](#part-6-kafka-events) | 18–20 | `product.created` event: producer, consumer, optional Kafka in Docker |
| [7. Coupons](#part-7-coupons) | 21–22 | coupon rules as pure functions, admin create/read, discount preview (422 with reason) |
| [8. Orders](#part-8-orders) | 23–25 | orders in one transaction, race-safe stock and coupon limits, snapshots |

Requirements: Node 20+ (built with 22.15), Docker Desktop, `npm i -g @nestjs/cli`.

---

## Part 1. Setup

### Step 1. Starter project and git

```bash
nest new coupons-orders-api        # choose npm; creates the folder + runs npm install
cd coupons-orders-api
git config user.email "you@example.com"   # this repo only (no --global)
git config user.name  "Your Name"
```

Add a [`.gitignore`](../.gitignore): `node_modules/`, `dist/`, `coverage/`, `.env`, editor files.

### Step 2. Postgres in Docker

File: [`docker-compose.yml`](../docker-compose.yml): `postgres:16-alpine`, user/password `app`, database `coupons_orders`, a named volume for the data, a health check.

```bash
docker compose up -d
docker compose ps        # STATUS "(healthy)", PORTS 127.0.0.1:5432->5432
```

- **`"127.0.0.1:5432:5432"`**, not `"5432:5432"`: only this machine can connect, not other devices on your Wi-Fi.
- The data lives in the Docker volume, so it survives `docker compose down` (but not `down -v`).

### Step 3. Environment files

| File | Committed? | Contents |
|---|---|---|
| [`.env.example`](../.env.example) | ✅ | placeholders for every setting |
| `.env` | ❌ never | real values: `DATABASE_URL`, later `JWT_SECRET` and the admin login |
| [`.env.test`](../.env.test) | ✅ | the **test** database (`coupons_orders_test`) and a test-only JWT secret |

```bash
cp .env.example .env
```

### Step 4. Prisma

```bash
npm i -D prisma@5.22.0
npm i @prisma/client@5.22.0
npx prisma init --datasource-provider postgresql
```

- Define the `Product` table in [`prisma/schema.prisma`](../prisma/schema.prisma). Money is an **integer in cents** (`priceCents: 4999` = 49.99), never a float.
- Create and apply the first migration:
  ```bash
  npx prisma migrate dev --name create_products_table
  ```
- **Naming rule:** name migrations after what they do (`create_products_table`, `add_products_constraints`). Prisma adds the UTC timestamp in front.
- Prisma 5 is pinned on purpose. An editor plugin built for Prisma 7 may underline `url = env("DATABASE_URL")`; that's a false alarm for Prisma 5.

---

## Part 2. Products API

### Step 5. Shared database client

Files: [`src/prisma/prisma.service.ts`](../src/prisma/prisma.service.ts), [`src/prisma/prisma.module.ts`](../src/prisma/prisma.module.ts)

- `PrismaService extends PrismaClient`: **one** instance = one connection pool, connected at startup.
- `PrismaModule` is `@Global()` and exports it, so any service can ask for it in its constructor.

### Step 6. Data in: DTOs

```bash
npm i @nestjs/swagger@7.4.2 class-validator@0.14.1 class-transformer@0.5.1
```

Files: [`create-product.dto.ts`](../src/products/dto/create-product.dto.ts), [`update-product.dto.ts`](../src/products/dto/update-product.dto.ts)

- Validation rules sit on each field (`@IsInt() @Min(0)`), like a Laravel FormRequest.
- `UpdateProductDto = PartialType(CreateProductDto)`: same rules, all optional (for PATCH).

### Step 7. Data out: entity

File: [`src/products/entities/product.entity.ts`](../src/products/entities/product.entity.ts)

- The response shape, like a Laravel API Resource. Adds a computed `price: "49.99"` for display.

### Step 8. Service, controller, module

Files: [`products.service.ts`](../src/products/products.service.ts), [`products.controller.ts`](../src/products/products.controller.ts), [`products.module.ts`](../src/products/products.module.ts)

- Controller = HTTP only (routes, status codes). Service = logic + database. No routes file: routes are decorators (`@Get(':id')`).
- `DELETE` returns **204** (`@HttpCode(204)`).

### Step 9. Wire it up

Files: [`src/app.module.ts`](../src/app.module.ts), [`src/app.setup.ts`](../src/app.setup.ts), [`src/swagger.ts`](../src/swagger.ts), [`src/main.ts`](../src/main.ts)

| Global piece | Where | Why there |
|---|---|---|
| `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`) | `AppModule` (`APP_PIPE`) | e2e tests build the app from `AppModule`, so they get it too |
| `ClassSerializerInterceptor` | `AppModule` (`APP_INTERCEPTOR`) | same |
| prefix `/api` + URI versioning (default `v1`) | `configureApp()` in `app.setup.ts` | Nest only sets these on the app object; `main.ts` and the tests both call it |
| Swagger at `/docs` | `swagger.ts` | keeps `main.ts` short |

Delete the starter Hello World files (`app.controller.ts`, `app.service.ts` and their tests).

```bash
npm run start:dev     # http://localhost:3000/api/v1/products · Swagger: http://localhost:3000/docs
```

---

## Part 3. Tests

### Step 10. Unit tests (mocks)

Example: [`products.service.spec.ts`](../test/unit/products/products.service.spec.ts)

- **Where they live:** `test/unit/`, in the same folders as `src/` (`src/coupons/coupons.service.ts` → `test/unit/coupons/coupons.service.spec.ts`). Nest's default is next to the code; a separate folder keeps `src/` to app code only. Jest finds them through `"roots": ["<rootDir>/test/unit"]` in `package.json`. E2e tests stay in `test/` (`*.e2e-spec.ts`).

- The real `PrismaService` is swapped for a fake: `{ provide: PrismaService, useValue: prismaMock }`.
- Fast (milliseconds), no database. Good for rules and edge cases.

```bash
npm test
```

### Step 11. E2e tests on a separate database

Files: [`test/products.e2e-spec.ts`](../test/products.e2e-spec.ts), [`test/assert-test-db.ts`](../test/assert-test-db.ts), [`test/setup-e2e.ts`](../test/setup-e2e.ts), [`test/jest-e2e.json`](../test/jest-e2e.json)

```bash
npm i -D dotenv-cli@7.4.2
npm run test:e2e
```

What `test:e2e` does ([`package.json`](../package.json) scripts):
1. **Guard:** refuses unless the database **name** ends in `_test`, *before* anything is deleted.
2. **Reset:** `prisma migrate reset --force` rebuilds `coupons_orders_test` from the migrations.
3. **Jest** runs the e2e files one at a time (`maxWorkers: 1`), each test creating its own data.

- `dotenv -o -e .env.test`: `-o` = `.env.test` wins even if your terminal already has a `DATABASE_URL`. Without it, the reset could wipe your **dev** database.
- E2e tests never run `main.ts`; that's why global settings live in `AppModule` and `configureApp()`.

---

## Part 4. Hardening

### Step 12. Bad input is a 400, never a 500

A code review found requests that crashed with a 500. Fixes, from the outside in:

| Layer | File | What it does |
|---|---|---|
| DTO | [`create-product.dto.ts`](../src/products/dto/create-product.dto.ts), [`update-product.dto.ts`](../src/products/dto/update-product.dto.ts) | optional ≠ nullable (`null` → 400); `@Max(2147483647)`, the `INTEGER` column limit |
| Id pipe | [`parse-id.pipe.ts`](../src/common/pipes/parse-id.pipe.ts) | ids must be 1…2147483647, else 400 |
| Global filter | [`prisma-exception.filter.ts`](../src/common/filters/prisma-exception.filter.ts) | Prisma not found (P2025) → 404, duplicate (P2002) → 409, still referenced (P2003) → 409 |
| Service | [`products.service.ts`](../src/products/products.service.ts) | update/delete in **one** query (no "check, then write" race) |
| Database | [`…_add_products_constraints`](../prisma/migrations/20261215181138_add_products_constraints/migration.sql) | `CHECK (stock >= 0)`, `CHECK ("priceCents" >= 0)`, `name VARCHAR(200)` |

- CHECK constraints are added **by hand** to the migration SQL: `schema.prisma` can't express them.
  ```bash
  npx prisma migrate dev --create-only --name add_products_constraints   # then edit migration.sql
  npx prisma migrate deploy
  ```
- If `migrate dev` says "non-interactive environment", create the migration folder yourself and use `migrate deploy`.

---

## Part 5. Auth

### Step 13. Packages and settings

```bash
npm i @nestjs/jwt@10.2.0 @nestjs/config@3.3.0 bcrypt@5.1.1
npm i -D @types/bcrypt@5.0.2
openssl rand -base64 48     # use the output as JWT_SECRET in .env
```

In `.env`: `JWT_SECRET`, `JWT_EXPIRES_IN="1h"`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (see [`.env.example`](../.env.example)).

File: [`src/config/env.validation.ts`](../src/config/env.validation.ts): the app **refuses to start** without `DATABASE_URL` or with a `JWT_SECRET` under 32 characters.

### Step 14. Users

```bash
npx prisma migrate dev --name create_users_table
```

Files: [`schema.prisma`](../prisma/schema.prisma) (`User`: unique email, `passwordHash`, `isAdmin`), [`users.service.ts`](../src/users/users.service.ts), [`user.entity.ts`](../src/users/entities/user.entity.ts)

- `UserEntity` has `@Exclude() passwordHash`: the hash is never in a response.
- A duplicate email needs no new code: Prisma P2002 → **409** through the filter from step 12.

### Step 15. Register and login

Files: [`auth.service.ts`](../src/auth/auth.service.ts), [`auth.controller.ts`](../src/auth/auth.controller.ts), [`register.dto.ts`](../src/auth/dto/register.dto.ts), [`login.dto.ts`](../src/auth/dto/login.dto.ts)

| Route | Result |
|---|---|
| `POST /api/v1/auth/register` | 201 user; 400 invalid; 409 email taken |
| `POST /api/v1/auth/login` | 200 `{ accessToken, tokenType: "Bearer", expiresIn }`; 401 |
| `GET /api/v1/auth/me` | 200 current user; 401 |

- Passwords: **bcrypt** hash (cost 10), never stored or returned as text. Max 72 characters (bcrypt's limit).
- Emails are trimmed and lowercased in register **and** login.
- Login gives the **same 401 message** for an unknown email and a wrong password, and compares against a dummy hash so both take the same time: no hint which emails exist.
- The token holds only `{ sub: userId }`. Anyone can read a JWT; only the server can sign one.
- **Rate limit** on login and register: `npm i @nestjs/throttler@6.4.0`, `ThrottlerModule` in [`auth.module.ts`](../src/auth/auth.module.ts), `@UseGuards(ThrottlerGuard)` on the two routes. 5 per minute per IP (`AUTH_RATE_LIMIT`), then **429**. Test: [`test/rate-limit.e2e-spec.ts`](../test/rate-limit.e2e-spec.ts).

### Step 16. Guards: secure by default

Files: [`jwt-auth.guard.ts`](../src/auth/guards/jwt-auth.guard.ts), [`admin.guard.ts`](../src/auth/guards/admin.guard.ts), [`decorators/`](../src/auth/decorators/), [`auth.module.ts`](../src/auth/auth.module.ts)

```
request → JwtAuthGuard: @Public()? skip. No/invalid/expired token → 401. Load user → request.user
        → AdminGuard:   @AdminOnly() and not isAdmin → 403
        → ValidationPipe → controller
```

- Both guards are **global** (`APP_GUARD` in `AuthModule`): every route needs a token unless it says `@Public()`. A forgotten decorator makes a route closed, never accidentally open.
- **401** = who are you? **403** = I know you, but you're not allowed.
- The user is loaded on every request, so deleting a user or removing admin rights works immediately.
- In [`products.controller.ts`](../src/products/products.controller.ts): reads are `@Public()`, writes are `@AdminOnly()`.
- Swagger gets an **Authorize** button (`.addBearerAuth()` in [`swagger.ts`](../src/swagger.ts)).

### Step 17. First admin, then try it

Register always creates normal users (`{"isAdmin": true}` → 400). The first admin comes from [`prisma/seed.ts`](../prisma/seed.ts):

```bash
npx prisma db seed       # "Admin ready: admin@example.com (id 1)"
npm run start:dev
```

- [`tsconfig.build.json`](../tsconfig.build.json) excludes `prisma/`. Otherwise the build output moves to `dist/src/main.js` and `npm run start:prod` breaks.
- In Swagger: `POST /auth/login` as admin → copy `accessToken` → **Authorize** → `POST /products` = 201. Without the token: 401. As a normal user: 403.

Tests: [`auth.service.spec.ts`](../test/unit/auth/auth.service.spec.ts), [`admin.guard.spec.ts`](../test/unit/auth/guards/admin.guard.spec.ts), [`test/auth.e2e-spec.ts`](../test/auth.e2e-spec.ts), [`test/helpers.ts`](../test/helpers.ts) (`loginAs(app, { isAdmin })`).

---

## Part 6. Kafka events

### Step 18. Packages, Kafka in Docker, settings

```bash
npm install @nestjs/microservices@^10 kafkajs
docker compose --profile kafka up -d     # Kafka only starts with this profile
```

Files: [`docker-compose.yml`](../docker-compose.yml) (`kafka` service, profile `kafka`, KRaft mode, `127.0.0.1:9092`), [`.env.example`](../.env.example), [`env.validation.ts`](../src/config/env.validation.ts)

- `KAFKA_BROKERS` is **optional**. Unset = Kafka off. Set = must look like `localhost:9092` or `host1:9092,host2:9092`, or the app refuses to start.
- [`kafka.config.ts`](../src/events/kafka.config.ts): topic names (`TOPICS`) and the shared Kafka settings for producer and consumer: idempotent producer, `producerOnlyMode` (no reply consumer), consumer group `coupons-orders-api` (Nest adds `-server`).

### Step 19. Producer: publish `product.created`

Files: [`event-publisher.ts`](../src/events/event-publisher.ts), [`kafka-event-publisher.ts`](../src/events/kafka-event-publisher.ts), [`noop-event-publisher.ts`](../src/events/noop-event-publisher.ts), [`events.module.ts`](../src/events/events.module.ts), [`product-created.event.ts`](../src/events/product-created.event.ts), [`products.service.ts`](../src/products/products.service.ts)

```
POST /api/v1/products → ProductsService.create
   1. prisma.product.create          (saved)
   2. events.publish('product.created', key = product id, event)
         → KafkaEventPublisher → ClientKafka.emit → Kafka topic (3 partitions)
   3. return 201                     (even if step 2 failed: logged, not thrown)
```

- Services depend on the abstract **`EventPublisher`**, not on Kafka. `EventsModule` (global) picks `KafkaEventPublisher` when `KAFKA_BROKERS` is set, else `NoopEventPublisher`. Unit tests inject a jest mock.
- **Key = product id**: all events of one product go to the same partition, so they stay in order.
- The event is a versioned **fact** with a unique `eventId` (consumers use it to skip duplicates).
- `client.emit()` returns a cold Observable: `lastValueFrom()` subscribes (sends) and waits for Kafka's ack.
- **Why a Kafka error doesn't fail the request**: the product is already saved; a 500 would make the client retry and create a duplicate. The event is lost instead. The real fix is a **transactional outbox**.

### Step 20. Consumer: `@EventPattern` in a hybrid app

Files: [`product-events.controller.ts`](../src/products/product-events.controller.ts), [`main.ts`](../src/main.ts), [`kafka-topics.ts`](../src/events/kafka-topics.ts)

```
main.ts (only when KAFKA_BROKERS is set):
   ensureKafkaTopics()            create product.created (3 partitions) if missing
   app.connectMicroservice(kafka) same process now also consumes Kafka
   app.startAllMicroservices()    Nest keeps asking Kafka for new messages
      → message on product.created → ProductEventsController.handleProductCreated(event, context)
```

- **Hybrid app**: one process serves HTTP and consumes Kafka. In a real system the consumer would usually be another service; here it shows both sides in one log.
- **`@Public()` on the consumer**: the global `JwtAuthGuard` also runs for Kafka handlers, and a Kafka message has no `Authorization` header.
- **Topics are created at startup** (`ensureKafkaTopics`): on a fresh Kafka, the consumer otherwise subscribes before the topic exists and crashes with *This server does not host this topic-partition*.
- On a fresh Kafka, the first second of logs may show `GroupCoordinator` / `InitProducerId` errors. Kafka is still loading its internal topics; KafkaJS retries on its own.

Try it: `KAFKA_BROKERS=localhost:9092 npm run start:dev`, create a product as admin, and the log shows `Published product.created (key N)` then `Received product.created for product N ... from partition P, offset O`.

Then notifications: an `order.created` consumer that confirms the order to the buyer (idempotent), and a "You have N new products" counter built without Kafka (counted on read). Why each is built that way: [kafka-consumer-notifications.md](kafka-consumer-notifications.md).

Tests: [`products.service.spec.ts`](../test/unit/products/products.service.spec.ts) (event sent with the right key and payload; Kafka down → still returns the product; DB error → nothing published), [`product-events.controller.spec.ts`](../test/unit/products/product-events.controller.spec.ts), [`events.module.spec.ts`](../test/unit/events/events.module.spec.ts) (which publisher for which env), [`env.validation.spec.ts`](../test/unit/config/env.validation.spec.ts).

## Part 7. Coupons

### Step 21. Table and rules

Files: [`schema.prisma`](../prisma/schema.prisma) (`DiscountType` enum, `Coupon`), migration `create_coupons_table` (unique `code` + CHECK constraints, including `usedCount <= usageLimit`), [`coupon-rules.ts`](../src/coupons/coupon-rules.ts)

- The rules are **pure functions**: `checkCoupon(coupon, subtotalCents, now)` and `discountFor()`. No database and no `new Date()` inside, so tests need no mocks or fake clock, and orders reuse them.
- Check order: inactive → expired (`now >= expiresAt`) → used up → below the minimum. First failure wins.
- Percent discounts round **down** (`Math.floor`); fixed discounts are capped at the subtotal.

### Step 22. Service, routes, 422

Files: [`coupons.service.ts`](../src/coupons/coupons.service.ts), [`coupons.controller.ts`](../src/coupons/coupons.controller.ts), [`coupon-rejected.exception.ts`](../src/coupons/coupon-rejected.exception.ts), DTOs in [`src/coupons/dto`](../src/coupons/dto)

- Codes are stored **uppercase**; a duplicate in another case hits the unique index → 409 from the global filter.
- `POST /coupons/:code/validate` is a read-only preview (200, not 201). A broken rule is a **422** with a `reason`.
- `CouponsModule` **exports** `CouponsService` so orders can use it.

Tests: [`coupon-rules.spec.ts`](../test/unit/coupons/coupon-rules.spec.ts), [`coupons.service.spec.ts`](../test/unit/coupons/coupons.service.spec.ts), [`coupons.e2e-spec.ts`](../test/coupons.e2e-spec.ts).

## Part 8. Orders

### Step 23. Tables

```bash
npx prisma migrate dev --create-only --name create_orders_tables   # then add the CHECKs by hand
npx prisma migrate dev
```

Files: [`schema.prisma`](../prisma/schema.prisma) (`Order`, `OrderItem`), migration `create_orders_tables`

- An order is a **snapshot**: `productName`, `unitPriceCents`, `couponCode`, `currency` and all amounts are copied at checkout.
- CHECK constraints make the math add up in the database: `quantity > 0`, `lineTotalCents = unitPriceCents × quantity` (as BIGINT, so the check itself can't overflow), `0 <= discountCents <= subtotalCents`, `totalCents = subtotalCents - discountCents`.
- `OrderItem → Product` is `ON DELETE RESTRICT`: deleting an ordered product is a 409 (P2003 in the global filter).

### Step 24. Pricing as a pure function

Files: [`order-pricing.ts`](../src/orders/order-pricing.ts), [`create-order.dto.ts`](../src/orders/dto/create-order.dto.ts)

- `priceOrder(items, products)` → lines (sorted by `productId`) + subtotal, or a problem: `PRODUCT_NOT_FOUND` (404), `OUT_OF_STOCK` / `ORDER_TOO_LARGE` (422).
- The client sends only `productId` + `quantity` (+ optional `couponCode`). Prices are never taken from the body: `forbidNonWhitelisted` turns a `priceCents` field into a 400.
- Nested validation needs **both** `@ValidateNested({ each: true })` and `@Type(() => OrderItemDto)`. `@ArrayUnique` rejects the same product twice.

### Step 25. The transaction and the race

Files: [`orders.service.ts`](../src/orders/orders.service.ts), [`coupons.service.ts`](../src/coupons/coupons.service.ts) (`findByCode(code, tx)`, `claimUse(id, tx)`), [`orders.controller.ts`](../src/orders/orders.controller.ts), [`orders.module.ts`](../src/orders/orders.module.ts)

```
POST /api/v1/orders → OrdersService.create(userId from the token, dto)
  prisma.$transaction(async (tx) => {
    1. tx.product.findMany(ids)                 404 if one is missing
    2. priceOrder(items, products)              422 OUT_OF_STOCK / ORDER_TOO_LARGE (early answer)
    3. coupons.findByCode(code, tx) + checkCoupon   404 / 422 with the coupon reason
    4. UPDATE "Product" ... WHERE stock >= qty  per product, ascending id; 0 rows → 422 OUT_OF_STOCK
    5. UPDATE "Coupon" ... WHERE "usedCount" < "usageLimit"   0 rows → 422 USAGE_LIMIT_REACHED
    6. tx.order.create({ items: { create: lines } })
  })   any throw → ROLLBACK of everything
```

- **Why steps 4–5 and not the reads**: two orders can both read "1 left". A conditional UPDATE locks the row; the second order waits, Postgres re-checks the WHERE on the updated row, 0 rows match.
- **Raw SQL (`$executeRaw`)** for the two UPDATEs: the coupon condition compares two columns, and the exact SQL is what matters. It's a tagged template, so values are sent as parameters (no SQL injection). Raw SQL skips `@updatedAt`, so it sets `"updatedAt" = CURRENT_TIMESTAMP` (the DB runs in UTC).
- **No deadlocks**: every order locks products in ascending id, then the coupon.
- `GET /orders/:id` for another user's order is a **404**, not 403 (don't reveal that the id exists).

Tests: [`order-pricing.spec.ts`](../test/unit/orders/order-pricing.spec.ts), [`orders.service.spec.ts`](../test/unit/orders/orders.service.spec.ts) (fake `$transaction`: write order, nothing written on failure, lost races), [`orders.e2e-spec.ts`](../test/orders.e2e-spec.ts): **2 parallel orders on a coupon's last use → one 201 and one 422, `usedCount` = 1, the loser's stock rolled back**; 5 parallel orders for the last item → one 201. Removing the `usedCount < usageLimit` condition makes the race test fail (checked).

---

## Check everything

```bash
npm run lint
npm test            # unit: 83 passed
npm run test:e2e    # e2e: 53 passed
npm run build && ls dist/main.js
```

Optional: browse the data in DBeaver (PostgreSQL, `localhost:5432`, database `coupons_orders`, user/password `app`; in SQL quote the table: `SELECT * FROM "Product";`, `SELECT * FROM "Order";`) or run `npx prisma studio`.
