import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Coupon, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CouponRejectedException } from './coupon-rejected.exception';
import { checkCoupon, couponDefinitionProblems } from './coupon-rules';
import { CreateCouponDto } from './dto/create-coupon.dto';

// Coupon storage and the "preview a discount" use case. The rules themselves are in
// coupon-rules.ts; this class only loads data, calls them and turns results into HTTP errors.
@Injectable()
export class CouponsService {
  constructor(private readonly prisma: PrismaService) {}

  // One place that decides how codes are compared: trimmed and uppercase.
  static normalizeCode(code: string): string {
    return code.trim().toUpperCase();
  }

  async create(dto: CreateCouponDto, now = new Date()): Promise<Coupon> {
    const expiresAt =
      dto.expiresAt === undefined ? undefined : new Date(dto.expiresAt);

    const problems = couponDefinitionProblems(
      { type: dto.type, value: dto.value, expiresAt },
      now,
    );
    if (problems.length > 0) {
      // Same body shape as the ValidationPipe's 400: { message: string[] }.
      throw new BadRequestException(problems);
    }

    // A duplicate code (any letter case) hits the unique index → P2002 → 409 from the global filter.
    return this.prisma.coupon.create({
      data: { ...dto, code: CouponsService.normalizeCode(dto.code), expiresAt },
    });
  }

  // `db` lets OrdersService run the same lookup inside its transaction.
  async findByCode(
    code: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<Coupon> {
    const coupon = await db.coupon.findUnique({
      where: { code: CouponsService.normalizeCode(code) },
    });
    if (!coupon) {
      throw new NotFoundException(`Coupon ${code} not found`);
    }
    return coupon;
  }

  // Read-only preview: does not change usedCount. Orders do that, race-safe (claimUse).
  async preview(code: string, subtotalCents: number, now = new Date()) {
    const coupon = await this.findByCode(code);
    const result = checkCoupon(coupon, subtotalCents, now);

    if (!result.ok) {
      throw new CouponRejectedException(result.reason, result.message);
    }

    return {
      code: coupon.code,
      subtotalCents,
      discountCents: result.discountCents,
      totalCents: subtotalCents - result.discountCents,
    };
  }

  // Takes one use of the coupon, race-safe. Must run inside the order's transaction.
  // One conditional UPDATE: Postgres locks the row, so a second order on the last use waits,
  // re-checks the WHERE on the new row, matches 0 rows, and gets false. No "read, then write" gap.
  // Raw SQL on purpose: the condition compares two columns, and the SQL is the whole point.
  // ("updatedAt" is set by hand: raw SQL skips Prisma's @updatedAt.)
  async claimUse(
    couponId: number,
    db: Prisma.TransactionClient,
  ): Promise<boolean> {
    const updated = await db.$executeRaw`
      UPDATE "Coupon"
      SET "usedCount" = "usedCount" + 1, "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = ${couponId}
        AND ("usageLimit" IS NULL OR "usedCount" < "usageLimit")`;
    return updated === 1;
  }
}
