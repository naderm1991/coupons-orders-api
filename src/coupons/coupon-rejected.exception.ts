import { UnprocessableEntityException } from '@nestjs/common';
import { CouponRejectionReason } from './coupon-rules';

// 422: the request is well-formed, but this coupon can't be used for it.
// (400 = bad input shape, 404 = no such coupon, 422 = valid input that breaks a business rule.)
// Body: { statusCode: 422, error, message, reason }, where `reason` is a stable code clients can switch on.
export class CouponRejectedException extends UnprocessableEntityException {
  constructor(reason: CouponRejectionReason, message: string) {
    super({
      statusCode: 422,
      error: 'Unprocessable Entity',
      message,
      reason,
    });
  }
}
