import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CouponRejectedException } from '../coupons/coupon-rejected.exception';
import { checkCoupon } from '../coupons/coupon-rules';
import { CouponsService } from '../coupons/coupons.service';
import { EventPublisher } from '../events/event-publisher';
import { TOPICS } from '../events/kafka.config';
import { orderCreatedEvent } from '../events/order-created.event';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { OrderWithItems } from './entities/order.entity';
import { priceOrder } from './order-pricing';
import { OrderRejectedException } from './order-rejected.exception';

// Placing and reading orders. Everything that changes data for one order runs in ONE
// database transaction: if any step throws, Postgres rolls back all of it (stock, coupon use, order).
@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly coupons: CouponsService,
    private readonly events: EventPublisher,
  ) {}

  // Steps (all inside the transaction):
  //  1. load the products            → 404 if one is missing
  //  2. price the lines (pure)       → 422 OUT_OF_STOCK / ORDER_TOO_LARGE (early answer)
  //  3. load + check the coupon      → 404 unknown code, 422 with the coupon's reason
  //  4. take the stock               → conditional UPDATE per product, in productId order
  //  5. take one coupon use          → conditional UPDATE (CouponsService.claimUse)
  //  6. save the order + its lines   → snapshot of names, prices and amounts
  // Then, AFTER the commit: publish order.created (the buyer's confirmation is sent from it).
  //
  // Race safety comes from steps 4 and 5, not from the reads in 1–3: two orders can both
  // read "1 left", but only one conditional UPDATE matches; the other gets 0 rows and a 422.
  // No deadlocks: every order locks products in ascending id, then the coupon, so two orders
  // never wait on each other in a circle.
  async create(
    userId: number,
    dto: CreateOrderDto,
    now = new Date(),
  ): Promise<OrderWithItems> {
    const order = await this.prisma.$transaction(async (tx) => {
      const products = await tx.product.findMany({
        where: { id: { in: dto.items.map((item) => item.productId) } },
      });

      const pricing = priceOrder(dto.items, products);
      if (!pricing.ok) {
        if (pricing.reason === 'PRODUCT_NOT_FOUND') {
          throw new NotFoundException(pricing.message);
        }
        throw new OrderRejectedException(pricing.reason, pricing.message);
      }
      const { lines, subtotalCents } = pricing;

      let coupon: { id: number; code: string } | null = null;
      let discountCents = 0;
      if (dto.couponCode !== undefined) {
        const found = await this.coupons.findByCode(dto.couponCode, tx);
        const check = checkCoupon(found, subtotalCents, now);
        if (!check.ok) {
          throw new CouponRejectedException(check.reason, check.message);
        }
        coupon = found;
        discountCents = check.discountCents;
      }

      for (const line of lines) {
        if (!(await this.takeStock(tx, line.productId, line.quantity))) {
          throw new OrderRejectedException(
            'OUT_OF_STOCK',
            `Product ${line.productId} sold out while ordering`,
          );
        }
      }

      if (coupon && !(await this.coupons.claimUse(coupon.id, tx))) {
        // Another order took the last use between our read (step 3) and now.
        throw new CouponRejectedException(
          'USAGE_LIMIT_REACHED',
          'This coupon has been used the maximum number of times',
        );
      }

      return tx.order.create({
        data: {
          userId,
          couponId: coupon?.id ?? null,
          couponCode: coupon?.code ?? null,
          subtotalCents,
          discountCents,
          totalCents: subtotalCents - discountCents,
          items: { create: lines },
        },
        include: { items: { orderBy: { productId: 'asc' } } },
      });
    });

    await this.publishOrderCreated(order);
    return order;
  }

  // Published only after the transaction commits: an event sent from inside it would
  // announce an order that a later rollback could still undo.
  // The order is already saved, so a Kafka failure is logged, not thrown: a 500 would make
  // the client retry and place a second order. Trade-off: that event (and the buyer's
  // confirmation) is lost; the fix is a transactional outbox (see ProductsService.create).
  private async publishOrderCreated(order: OrderWithItems): Promise<void> {
    try {
      await this.events.publish(
        TOPICS.orderCreated,
        String(order.id), // key: all events of one order land on one partition, in order
        orderCreatedEvent(order),
      );
    } catch (error) {
      this.logger.error(
        `Order ${order.id} saved, but publishing ${TOPICS.orderCreated} failed: ${(error as Error).message}`,
      );
    }
  }

  // Newest first. Only the caller's own orders.
  findAllForUser(userId: number): Promise<OrderWithItems[]> {
    return this.prisma.order.findMany({
      where: { userId },
      orderBy: { id: 'desc' },
      include: { items: { orderBy: { productId: 'asc' } } },
    });
  }

  // Someone else's order is a 404, not a 403: a 403 would tell the caller the id exists.
  async findOneForUser(id: number, userId: number): Promise<OrderWithItems> {
    const order = await this.prisma.order.findFirst({
      where: { id, userId },
      include: { items: { orderBy: { productId: 'asc' } } },
    });
    if (!order) {
      throw new NotFoundException(`Order ${id} not found`);
    }
    return order;
  }

  // Race-safe stock decrement: only succeeds if enough stock is left at the moment of the
  // UPDATE (the row is locked until the transaction ends). CHECK (stock >= 0) is the safety net.
  private async takeStock(
    tx: Prisma.TransactionClient,
    productId: number,
    quantity: number,
  ): Promise<boolean> {
    const updated = await tx.$executeRaw`
      UPDATE "Product"
      SET "stock" = "stock" - ${quantity}, "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = ${productId} AND "stock" >= ${quantity}`;
    return updated === 1;
  }
}
