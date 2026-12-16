import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Coupon, DiscountType } from '@prisma/client';
import { PrismaService } from '../../../src/prisma/prisma.service';
import { CouponRejectedException } from '../../../src/coupons/coupon-rejected.exception';
import { CouponsService } from '../../../src/coupons/coupons.service';

// Unit test: CouponsService with a fake Prisma. The rules have their own tests
// (coupon-rules.spec.ts); here we check the glue: code normalising and error mapping.
describe('CouponsService', () => {
  let service: CouponsService;
  const now = new Date('2026-12-16T12:00:00.000Z');

  const prismaMock = {
    coupon: { create: jest.fn(), findUnique: jest.fn() },
  };

  const save10: Coupon = {
    id: 1,
    code: 'SAVE10',
    type: DiscountType.PERCENTAGE,
    value: 10,
    minOrderCents: 5000,
    usageLimit: null,
    usedCount: 0,
    expiresAt: null,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        CouponsService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();
    service = moduleRef.get(CouponsService);
  });

  it('create saves the code in uppercase and the expiry as a Date', async () => {
    prismaMock.coupon.create.mockResolvedValue(save10);

    await service.create(
      {
        code: 'save10',
        type: DiscountType.PERCENTAGE,
        value: 10,
        expiresAt: '2027-01-01T00:00:00Z',
      },
      now,
    );

    expect(prismaMock.coupon.create).toHaveBeenCalledWith({
      data: {
        code: 'SAVE10',
        type: DiscountType.PERCENTAGE,
        value: 10,
        expiresAt: new Date('2027-01-01T00:00:00Z'),
      },
    });
  });

  it('create rejects a percentage over 100 with 400, without touching the database', async () => {
    await expect(
      service.create(
        { code: 'BAD', type: DiscountType.PERCENTAGE, value: 150 },
        now,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prismaMock.coupon.create).not.toHaveBeenCalled();
  });

  it('findByCode looks up the uppercase code and throws 404 when missing', async () => {
    prismaMock.coupon.findUnique.mockResolvedValue(null);

    await expect(service.findByCode(' save10 ')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prismaMock.coupon.findUnique).toHaveBeenCalledWith({
      where: { code: 'SAVE10' },
    });
  });

  it('preview returns subtotal, discount and total', async () => {
    prismaMock.coupon.findUnique.mockResolvedValue(save10);

    await expect(service.preview('save10', 12000, now)).resolves.toEqual({
      code: 'SAVE10',
      subtotalCents: 12000,
      discountCents: 1200,
      totalCents: 10800,
    });
  });

  it('preview throws 422 with the rejection reason', async () => {
    prismaMock.coupon.findUnique.mockResolvedValue(save10);

    const error = await service
      .preview('SAVE10', 100, now)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CouponRejectedException);
    expect((error as CouponRejectedException).getStatus()).toBe(422);
    expect((error as CouponRejectedException).getResponse()).toMatchObject({
      reason: 'MIN_ORDER_NOT_MET',
    });
  });

  it('findByCode can run on a transaction client instead of the shared Prisma', async () => {
    const tx = { coupon: { findUnique: jest.fn().mockResolvedValue(save10) } };

    await service.findByCode(' save10 ', tx as never);

    expect(tx.coupon.findUnique).toHaveBeenCalledWith({
      where: { code: 'SAVE10' },
    });
    expect(prismaMock.coupon.findUnique).not.toHaveBeenCalled();
  });

  it('claimUse is true only when the conditional UPDATE changed exactly 1 row', async () => {
    const tx = { $executeRaw: jest.fn() };

    tx.$executeRaw.mockResolvedValueOnce(1);
    await expect(service.claimUse(5, tx as never)).resolves.toBe(true);

    tx.$executeRaw.mockResolvedValueOnce(0); // limit reached, or the coupon was removed
    await expect(service.claimUse(5, tx as never)).resolves.toBe(false);

    // The SQL keeps the limit check in the WHERE clause, next to the increment.
    const sql = (tx.$executeRaw.mock.calls[0][0] as string[]).join('?');
    expect(sql).toContain('"usedCount" = "usedCount" + 1');
    expect(sql).toContain('"usageLimit" IS NULL OR "usedCount" < "usageLimit"');
  });
});
