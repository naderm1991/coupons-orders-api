import { DiscountType } from '@prisma/client';
import {
  checkCoupon,
  CouponForRules,
  couponDefinitionProblems,
  discountFor,
} from '../../../src/coupons/coupon-rules';

// Pure-function tests: no Nest, no database, no mocks. A fixed "now" makes expiry exact.
describe('coupon rules', () => {
  const now = new Date('2026-12-16T12:00:00.000Z');

  // A coupon that passes every rule; each test changes only the field it is about.
  const valid: CouponForRules = {
    type: DiscountType.PERCENTAGE,
    value: 10,
    minOrderCents: 5000,
    usageLimit: 100,
    usedCount: 0,
    expiresAt: new Date('2026-12-31T00:00:00.000Z'),
    isActive: true,
  };

  describe('checkCoupon', () => {
    it('accepts a valid coupon and returns the discount', () => {
      expect(checkCoupon(valid, 12000, now)).toEqual({
        ok: true,
        discountCents: 1200,
      });
    });

    it('rejects an inactive coupon', () => {
      expect(
        checkCoupon({ ...valid, isActive: false }, 12000, now),
      ).toMatchObject({
        ok: false,
        reason: 'INACTIVE',
      });
    });

    it('rejects an expired coupon', () => {
      const expired = {
        ...valid,
        expiresAt: new Date('2026-12-01T00:00:00.000Z'),
      };
      expect(checkCoupon(expired, 12000, now)).toMatchObject({
        ok: false,
        reason: 'EXPIRED',
      });
    });

    it('treats the exact expiry moment as expired', () => {
      expect(
        checkCoupon({ ...valid, expiresAt: now }, 12000, now),
      ).toMatchObject({
        ok: false,
        reason: 'EXPIRED',
      });
    });

    it('accepts a coupon one millisecond before it expires', () => {
      const almost = { ...valid, expiresAt: new Date(now.getTime() + 1) };
      expect(checkCoupon(almost, 12000, now)).toMatchObject({ ok: true });
    });

    it('accepts a coupon with no expiry date', () => {
      expect(
        checkCoupon({ ...valid, expiresAt: null }, 12000, now),
      ).toMatchObject({ ok: true });
    });

    it('rejects a coupon whose usage limit is reached', () => {
      const usedUp = { ...valid, usageLimit: 3, usedCount: 3 };
      expect(checkCoupon(usedUp, 12000, now)).toMatchObject({
        ok: false,
        reason: 'USAGE_LIMIT_REACHED',
      });
    });

    it('accepts the last remaining use', () => {
      const lastUse = { ...valid, usageLimit: 3, usedCount: 2 };
      expect(checkCoupon(lastUse, 12000, now)).toMatchObject({ ok: true });
    });

    it('never runs out when there is no usage limit', () => {
      const unlimited = { ...valid, usageLimit: null, usedCount: 1_000_000 };
      expect(checkCoupon(unlimited, 12000, now)).toMatchObject({ ok: true });
    });

    it('rejects a subtotal below the minimum order', () => {
      expect(checkCoupon(valid, 4999, now)).toMatchObject({
        ok: false,
        reason: 'MIN_ORDER_NOT_MET',
      });
    });

    it('accepts a subtotal exactly at the minimum order', () => {
      expect(checkCoupon(valid, 5000, now)).toEqual({
        ok: true,
        discountCents: 500,
      });
    });

    it('reports the first failing rule: inactive before expired before used up', () => {
      const everythingWrong = {
        ...valid,
        isActive: false,
        expiresAt: new Date('2026-01-01T00:00:00.000Z'),
        usageLimit: 1,
        usedCount: 1,
      };
      expect(checkCoupon(everythingWrong, 0, now)).toMatchObject({
        reason: 'INACTIVE',
      });
      expect(
        checkCoupon({ ...everythingWrong, isActive: true }, 0, now),
      ).toMatchObject({
        reason: 'EXPIRED',
      });
    });
  });

  describe('discountFor', () => {
    it('rounds a percentage discount down to a whole cent', () => {
      // 10% of 999 cents = 99.9 cents → 99 (never more than the advertised percent)
      expect(
        discountFor({ type: DiscountType.PERCENTAGE, value: 10 }, 999),
      ).toBe(99);
    });

    it('gives the whole subtotal for 100%', () => {
      expect(
        discountFor({ type: DiscountType.PERCENTAGE, value: 100 }, 12345),
      ).toBe(12345);
    });

    it('stays exact for the largest subtotal (no float drift)', () => {
      expect(
        discountFor(
          { type: DiscountType.PERCENTAGE, value: 33 },
          2_147_483_647,
        ),
      ).toBe(708_669_603);
    });

    it('takes a fixed amount off', () => {
      expect(
        discountFor({ type: DiscountType.FIXED, value: 1500 }, 12000),
      ).toBe(1500);
    });

    it('never takes more than the subtotal for a fixed amount', () => {
      expect(discountFor({ type: DiscountType.FIXED, value: 1500 }, 900)).toBe(
        900,
      );
    });
  });

  describe('couponDefinitionProblems', () => {
    it('accepts a normal coupon', () => {
      expect(
        couponDefinitionProblems(
          { type: DiscountType.PERCENTAGE, value: 100 },
          now,
        ),
      ).toEqual([]);
    });

    it('rejects more than 100% for a percentage coupon', () => {
      expect(
        couponDefinitionProblems(
          { type: DiscountType.PERCENTAGE, value: 101 },
          now,
        ),
      ).toEqual(['value must not be greater than 100 for a PERCENTAGE coupon']);
    });

    it('allows a fixed amount above 100 (it is cents, not percent)', () => {
      expect(
        couponDefinitionProblems(
          { type: DiscountType.FIXED, value: 5000 },
          now,
        ),
      ).toEqual([]);
    });

    it('rejects an expiry date that is not in the future', () => {
      expect(
        couponDefinitionProblems(
          { type: DiscountType.FIXED, value: 500, expiresAt: now },
          now,
        ),
      ).toEqual(['expiresAt must be in the future']);
    });
  });
});
