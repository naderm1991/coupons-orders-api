import { MAX_INT32 } from '../../../src/common/constants';
import {
  priceOrder,
  ProductForPricing,
} from '../../../src/orders/order-pricing';

// Pure-function tests: plain objects in, a result out. No Nest, no database.
describe('priceOrder', () => {
  const mug: ProductForPricing = {
    id: 1,
    name: 'Coffee mug',
    priceCents: 4999,
    stock: 10,
  };
  const tea: ProductForPricing = {
    id: 2,
    name: 'Tea',
    priceCents: 350,
    stock: 3,
  };

  it('builds lines with copied names and prices, and the subtotal', () => {
    expect(
      priceOrder(
        [
          { productId: 1, quantity: 2 },
          { productId: 2, quantity: 3 },
        ],
        [mug, tea],
      ),
    ).toEqual({
      ok: true,
      subtotalCents: 2 * 4999 + 3 * 350,
      lines: [
        {
          productId: 1,
          productName: 'Coffee mug',
          unitPriceCents: 4999,
          quantity: 2,
          lineTotalCents: 9998,
        },
        {
          productId: 2,
          productName: 'Tea',
          unitPriceCents: 350,
          quantity: 3,
          lineTotalCents: 1050,
        },
      ],
    });
  });

  it('returns lines sorted by productId, whatever the request order (lock order)', () => {
    const result = priceOrder(
      [
        { productId: 2, quantity: 1 },
        { productId: 1, quantity: 1 },
      ],
      [tea, mug],
    );
    expect(result.ok && result.lines.map((l) => l.productId)).toEqual([1, 2]);
  });

  it('reports a missing product', () => {
    expect(priceOrder([{ productId: 9, quantity: 1 }], [mug])).toMatchObject({
      ok: false,
      reason: 'PRODUCT_NOT_FOUND',
      message: 'Product 9 not found',
    });
  });

  it('accepts exactly the stock left, rejects one more', () => {
    expect(priceOrder([{ productId: 2, quantity: 3 }], [tea]).ok).toBe(true);
    expect(priceOrder([{ productId: 2, quantity: 4 }], [tea])).toMatchObject({
      ok: false,
      reason: 'OUT_OF_STOCK',
      message: 'Only 3 of product 2 left',
    });
  });

  it('allows a subtotal of exactly MAX_INT32, rejects one cent more', () => {
    const big = { ...mug, priceCents: MAX_INT32, stock: 1000 };
    expect(priceOrder([{ productId: 1, quantity: 1 }], [big]).ok).toBe(true);

    const result = priceOrder(
      [
        { productId: 1, quantity: 1 },
        { productId: 2, quantity: 1 },
      ],
      [big, { ...tea, priceCents: 1 }],
    );
    expect(result).toMatchObject({ ok: false, reason: 'ORDER_TOO_LARGE' });
  });

  it('keeps the largest possible line exact (no float drift)', () => {
    const big = { ...mug, priceCents: MAX_INT32, stock: 1000 };
    // 1000 × MAX_INT32 is too large for an order, but the math must still be exact
    // so the size check compares the true number.
    expect(MAX_INT32 * 1000).toBe(2_147_483_647_000);
    expect(priceOrder([{ productId: 1, quantity: 1000 }], [big])).toMatchObject(
      { ok: false, reason: 'ORDER_TOO_LARGE' },
    );
  });
});
