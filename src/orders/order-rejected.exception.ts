import { UnprocessableEntityException } from '@nestjs/common';
import { OrderProblemReason } from './order-pricing';

// 422 with a stable `reason`, the same body shape as CouponRejectedException:
// { statusCode: 422, error, message, reason }. A rejected coupon inside an order
// still uses CouponRejectedException, so clients see one reason list per kind.
export class OrderRejectedException extends UnprocessableEntityException {
  constructor(
    reason: Exclude<OrderProblemReason, 'PRODUCT_NOT_FOUND'>,
    message: string,
  ) {
    super({
      statusCode: 422,
      error: 'Unprocessable Entity',
      message,
      reason,
    });
  }
}
