import { Product } from '@prisma/client';
import { MAX_INT32 } from '../common/constants';

// Pure functions, like coupon-rules.ts: no database, no Nest. OrdersService loads the
// products, calls priceOrder(), then does the writes. Unit tests use plain objects.

// Why an order can't be placed. PRODUCT_NOT_FOUND becomes a 404; the others a 422.
export type OrderProblemReason =
  'PRODUCT_NOT_FOUND' | 'OUT_OF_STOCK' | 'ORDER_TOO_LARGE';

export interface OrderLine {
  productId: number;
  productName: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

export type OrderPricing =
  | { ok: true; lines: OrderLine[]; subtotalCents: number }
  | { ok: false; reason: OrderProblemReason; message: string };

export type ProductForPricing = Pick<
  Product,
  'id' | 'name' | 'priceCents' | 'stock'
>;

// Builds the order lines from the requested items and the products as they are NOW:
// the price and name are copied (snapshot), so a later price change never changes this order.
// Lines come back sorted by productId: OrdersService updates stock in that order (see there why).
export function priceOrder(
  items: { productId: number; quantity: number }[],
  products: ProductForPricing[],
): OrderPricing {
  const byId = new Map(products.map((product) => [product.id, product]));
  const sorted = [...items].sort((a, b) => a.productId - b.productId);

  const lines: OrderLine[] = [];
  for (const item of sorted) {
    const product = byId.get(item.productId);
    if (!product) {
      return {
        ok: false,
        reason: 'PRODUCT_NOT_FOUND',
        message: `Product ${item.productId} not found`,
      };
    }

    // A friendly early answer only. Under load the stock can change after this read,
    // so the real guard is the conditional UPDATE in OrdersService (and CHECK stock >= 0).
    if (product.stock < item.quantity) {
      return {
        ok: false,
        reason: 'OUT_OF_STOCK',
        message: `Only ${product.stock} of product ${product.id} left`,
      };
    }

    lines.push({
      productId: product.id,
      productName: product.name,
      unitPriceCents: product.priceCents,
      quantity: item.quantity,
      // price ≤ 2^31 and quantity ≤ 1000: far below 2^53, so the JS number is exact.
      lineTotalCents: product.priceCents * item.quantity,
    });
  }

  const subtotalCents = lines.reduce(
    (sum, line) => sum + line.lineTotalCents,
    0,
  );

  // Every amount is stored in an INTEGER column. Checking the subtotal is enough:
  // each line total is ≤ the subtotal (no negative prices).
  if (subtotalCents > MAX_INT32) {
    return {
      ok: false,
      reason: 'ORDER_TOO_LARGE',
      message: `Order subtotal must not be more than ${MAX_INT32} cents`,
    };
  }

  return { ok: true, lines, subtotalCents };
}
