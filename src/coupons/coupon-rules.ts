import { Coupon, DiscountType } from '@prisma/client';

// Pure functions: no database, no Nest, no clock. Everything they need is passed in,
// so unit tests can check every rule with plain objects and a fixed "now".
// CouponsService (preview) and OrdersService (step 4) both use them, so the rules live in one place.

// Why a coupon can't be used. Stable codes for clients; the message is for humans.
export type CouponRejectionReason =
  'INACTIVE' | 'EXPIRED' | 'USAGE_LIMIT_REACHED' | 'MIN_ORDER_NOT_MET';

export type CouponCheck =
  | { ok: true; discountCents: number }
  | { ok: false; reason: CouponRejectionReason; message: string };

// The fields the rules read. Taking Pick<> instead of the whole Coupon keeps tests short.
export type CouponForRules = Pick<
  Coupon,
  | 'type'
  | 'value'
  | 'minOrderCents'
  | 'usageLimit'
  | 'usedCount'
  | 'expiresAt'
  | 'isActive'
>;

// Checks the rules in a fixed order (the first failing rule wins), then computes the discount.
// Order: switched off → expired → used up → cart too small. The first three are about the
// coupon itself; the last one is the only rule the shopper can fix by adding items.
export function checkCoupon(
  coupon: CouponForRules,
  subtotalCents: number,
  now: Date,
): CouponCheck {
  if (!coupon.isActive) {
    return {
      ok: false,
      reason: 'INACTIVE',
      message: 'This coupon is not active',
    };
  }

  // Expired AT expiresAt, not one millisecond later: "valid until 23:59:59" means
  // expiresAt = next midnight, and a request exactly at midnight is too late.
  if (
    coupon.expiresAt !== null &&
    now.getTime() >= coupon.expiresAt.getTime()
  ) {
    return { ok: false, reason: 'EXPIRED', message: 'This coupon has expired' };
  }

  // This is a preview check only. Under load two orders can both pass it for the last use,
  // so step 4 also raises usedCount with a conditional UPDATE inside the order transaction.
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    return {
      ok: false,
      reason: 'USAGE_LIMIT_REACHED',
      message: 'This coupon has been used the maximum number of times',
    };
  }

  if (subtotalCents < coupon.minOrderCents) {
    return {
      ok: false,
      reason: 'MIN_ORDER_NOT_MET',
      message: `Order subtotal must be at least ${coupon.minOrderCents} cents`,
    };
  }

  return { ok: true, discountCents: discountFor(coupon, subtotalCents) };
}

// Rounding rule (written down because money bugs hide here):
// - PERCENTAGE: round DOWN to a whole cent. 10% of 999 cents = 99.9 → 99. The shop never
//   gives more than the advertised percent, and integer math keeps it exact (no floats).
// - FIXED: never more than the subtotal, so the total can't go below 0.
export function discountFor(
  coupon: Pick<Coupon, 'type' | 'value'>,
  subtotalCents: number,
): number {
  if (coupon.type === DiscountType.PERCENTAGE) {
    // subtotal ≤ 2^31 and value ≤ 100, so the product stays far below 2^53: exact in a JS number.
    return Math.floor((subtotalCents * coupon.value) / 100);
  }
  return Math.min(coupon.value, subtotalCents);
}

// Rules for CREATING a coupon that need two fields at once (the DTO checks each field alone).
// Returns the problems as messages, the same shape the ValidationPipe uses for a 400.
export function couponDefinitionProblems(
  definition: { type: DiscountType; value: number; expiresAt?: Date },
  now: Date,
): string[] {
  const problems: string[] = [];
  if (definition.type === DiscountType.PERCENTAGE && definition.value > 100) {
    problems.push('value must not be greater than 100 for a PERCENTAGE coupon');
  }
  if (definition.expiresAt && definition.expiresAt.getTime() <= now.getTime()) {
    problems.push('expiresAt must be in the future');
  }
  return problems;
}
