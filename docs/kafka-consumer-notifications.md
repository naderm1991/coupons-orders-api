# Notifications: when to use a Kafka consumer, and when not to

Diagrams for everything below: open [kafka-consumer-notifications.html](kafka-consumer-notifications.html) in a browser.

The project has two kinds of customer notification. They look alike, but they're built in **opposite ways**, on purpose:

| | Order confirmation | New products |
|---|---|---|
| Example | "Order #42 confirmed: 3 items, total $89.99. You saved $9.99 with SAVE10." | "You have 5 new products" |
| Who gets it | **One** customer: the buyer | **Every** customer, with the same message |
| Built with | A **Kafka consumer** on `order.created` writes one row | **Nothing is written.** It's counted when the customer asks |
| Rows per event | 1 | 0 |
| Route | `GET /notifications` | `GET /notifications/new-products` and `POST /notifications/new-products/seen` |

The rule behind it:
- **Personal** message → write it when the event happens (**fan-out on write**). Each row is different anyway.
- **Broadcast**, the same for everyone → compute it when someone looks (**fan-out on read**). Writing one copy per customer would be 100,000 identical rows per product.

---

## Part 1. Order confirmation: a Kafka consumer

### The flow

```
Customer: POST /orders
  └─► OrdersService.create()
        1. ONE transaction: take stock, take coupon use, save the order   (Postgres)
        2. AFTER the commit: publish order.created, key = order id        (Kafka)
        3. 201 Created  ◄── the customer is done here
                                   │
            order.created ─────────┘
                │  @EventPattern
                ▼
        OrderEventsController.handleOrderCreated()
          → NotificationsService.notifyOrderConfirmed()
              INSERT 1 notification ... ON CONFLICT DO NOTHING

Customer: GET /notifications  →  "Order #42 confirmed: 3 items, total $89.99. You saved $9.99 with SAVE10."
```

### Why use a consumer here, and not code inside `POST /orders`

- **The order transaction stays short.** It locks product and coupon rows, and every extra step keeps other buyers waiting on those locks.
- **A notification problem must never fail an order.** If the notifications table is slow or broken, the order still succeeds. The confirmation follows once the consumer catches up.
- **More reactions later, no change to orders.** An email, an invoice PDF or loyalty points: each one is another consumer group on the same `order.created`, and `OrdersService` doesn't change.

### Publish after the commit, never inside the transaction

```ts
const order = await this.prisma.$transaction(async (tx) => { ... });   // committed
await this.publishOrderCreated(order);                                 // then announce it
```

If the event were sent inside the transaction and the transaction then rolled back (for example, the coupon ran out), consumers would confirm an order that doesn't exist.

If Kafka fails **after** the commit, the order is still returned with 201 and the error is logged. A 500 would make the client retry and place a **second** order. The trade-off is that this event, and the buyer's confirmation, is lost. The full fix is a **transactional outbox**: save the event in the same transaction, and have a worker publish it.

### Idempotency: the same event can arrive twice

Kafka delivers **at least once**. If the consumer crashes after the insert but before the offset is committed, the message comes again.

```prisma
model Notification {
  eventId String @db.VarChar(36)   // the event's unique id, set by the producer
  @@unique([userId, eventId])      // one notification per user per event, enforced by Postgres
}
```

```ts
await prisma.notification.createMany({ data: [...], skipDuplicates: true });
// INSERT ... ON CONFLICT DO NOTHING → returns count 1 the first time, 0 on a redelivery
```

The consumer logs `Notified user 7: order 42 confirmed` the first time, and `already sent (duplicate delivery), skipped` after that. The customer sees one notification.

### Code

| File | Role |
|---|---|
| [`src/events/order-created.event.ts`](../src/events/order-created.event.ts) | The event: `eventId`, `version`, the buyer, the amounts and the items |
| [`src/orders/orders.service.ts`](../src/orders/orders.service.ts) | Publishes `order.created` after the commit (`publishOrderCreated`) |
| [`src/orders/order-events.controller.ts`](../src/orders/order-events.controller.ts) | **The consumer** (`@EventPattern('order.created')`) |
| [`src/notifications/notifications.service.ts`](../src/notifications/notifications.service.ts) | `notifyOrderConfirmed()`, `orderConfirmedMessage()`, `findForUser()` |

---

## Part 2. "You have N new products": no consumer, counted on read

### Why not a notification per product?

The first version wrote one notification per customer for every new product:
- **For the customer:** 50 new products a day would mean 50 notifications a day. That's spam.
- **For the database:** 100,000 customers × 50 products = **5 million rows a day**, all saying the same thing.

### What it does instead

One timestamp per customer, and a count:

```
User.newProductsSeenAt = 2026-12-10            (null = never looked → use the account's createdAt)

GET /notifications/new-products
  → SELECT COUNT(*) FROM "Product" WHERE "createdAt" > '2026-12-10' AND stock > 0
  → { "count": 5, "since": "2026-12-10T…", "latest": [ 5 newest products ] }

POST /notifications/new-products/seen           (the customer opened New Arrivals)
  → newProductsSeenAt = now                      → count goes back to 0
```

| | Notification per product (old) | Count on read (now) |
|---|---|---|
| Admin creates a product | 100,000 INSERTs | **0 writes** |
| Customer opens the app | read their rows | 1 `COUNT` + 1 `SELECT` (on the `Product(createdAt)` index) |
| Duplicate Kafka delivery | needs the duplicate guard | nothing to guard: nothing is written |
| Product deleted or sold out | a stale notification stays | drops out of the count automatically |

**Rules:**
- **Out-of-stock products don't count.** "New!" followed by "sold out" is a bad experience.
- **A brand-new customer starts at 0.** Every product in the shop is new to them, so a counter would mean nothing. They see everything on the normal product list.

**Kafka isn't needed for this.** The `product.created` event is still published, and its consumer still logs it, ready for work that does need an event, such as updating a search index. But "N new products" is a plain query. Picking the simpler tool is part of the design.

### Code

| File | Role |
|---|---|
| [`src/notifications/notifications.service.ts`](../src/notifications/notifications.service.ts) | `newProductsSummary(user)`, `markNewProductsSeen(userId)` |
| [`src/notifications/notifications.controller.ts`](../src/notifications/notifications.controller.ts) | `GET /notifications/new-products`, `POST /notifications/new-products/seen` |
| [`prisma/schema.prisma`](../prisma/schema.prisma) | `User.newProductsSeenAt`, index on `Product(createdAt)` |

---

## Tables

| Column | Why |
|---|---|
| `Notification.userId` → `User`, `ON DELETE CASCADE` | Deleting a user deletes their notifications |
| `Notification.orderId`, plain `Int?`, **no foreign key** | In a real system, notifications live in another service's database. The message text is a snapshot anyway |
| `Notification.type` enum (`ORDER_CONFIRMED`) | A later "order shipped" adds a value, not a table |
| `Notification.readAt` | `null` = unread, ready for a "mark as read" route |
| `@@unique([userId, eventId])` | The idempotency guard |
| `@@index([userId, createdAt])` | `GET /notifications`: this user's notifications, newest first |
| `User.newProductsSeenAt` | The "seen up to here" marker for the new-products counter |
| `@@index([createdAt])` on `Product` | Makes "products created after X" fast |

Migration: [`20261217120000_add_notifications`](../prisma/migrations/20261217120000_add_notifications/migration.sql).

---

## Try it

```bash
docker compose --profile kafka up -d
npx prisma migrate dev
KAFKA_BROKERS=localhost:9092 npm run start:dev
```

1. As a customer, place an order with `POST /api/v1/orders`. The log shows:
   ```
   [OrdersService]          ...
   [KafkaEventPublisher]    Published order.created (key 42)
   [OrderEventsController]  Received order.created for order 42 (user 7) from partition 1, offset 0
   [OrderEventsController]  Notified user 7: order 42 confirmed
   ```
2. `GET /api/v1/notifications` → `"Order #42 confirmed: 2 items, total $99.98."`
3. As the admin, create two products. Then, as the customer, call `GET /api/v1/notifications/new-products` → `"count": 2`.
4. `POST /api/v1/notifications/new-products/seen`, then `GET` again → `"count": 0`.

Without `KAFKA_BROKERS`, orders still work, but no confirmation is created because no event is published. The new-products counter works either way.

---

## Tests

| Test | What it proves |
|---|---|
| [`test/unit/orders/orders.service.spec.ts`](../test/unit/orders/orders.service.spec.ts) | `order.created` is published **after** the order is saved, with key = order id and the right payload; Kafka down → the order is still returned; a rejected order publishes nothing |
| [`test/unit/orders/order-events.controller.spec.ts`](../test/unit/orders/order-events.controller.spec.ts) | The consumer logs partition and offset, notifies the buyer, logs a duplicate as skipped, and lets a database error reach Nest |
| [`test/unit/notifications/notifications.service.spec.ts`](../test/unit/notifications/notifications.service.spec.ts) | The message text (with and without a coupon, 1 item vs many), `skipDuplicates`, the new-products query (in stock, after `newProductsSeenAt`, or account creation when null), and the reset |
| [`test/notifications.e2e-spec.ts`](../test/notifications.e2e-spec.ts) | Real database: the buyer sees the confirmation and others don't; **the same event twice gives 1 row**; a new customer starts at 0; out-of-stock products aren't counted; seen resets to 0 and later products count again; **creating a product writes 0 notification rows**; tokens are required |

```bash
npm test             # unit
npm run test:e2e     # needs Postgres (docker compose up -d)
```

---

## What a bigger system would add

- **A separate notifications service** that consumes `order.created`, instead of a consumer inside the API process (a NestJS hybrid app here, so both sides show in one log).
- **Retries and a dead-letter topic** for messages that keep failing. See `kafka-orders-node` for a hand-written version.
- **A transactional outbox**, so a Kafka outage right after the commit can't lose the confirmation.
- **More channels from the same event:** email or push as **separate consumer groups** on `order.created`, each with its own duplicate guard. An email can't be taken back.
- **Category follows** ("new in Coffee & Tea") as a filter on the same counted-on-read query.
- **`PATCH /notifications/:id/read`** and an unread count.
