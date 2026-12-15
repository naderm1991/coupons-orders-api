import { ApiProperty } from '@nestjs/swagger';
import { Product } from '@prisma/client';
import { Expose } from 'class-transformer';

// The shape of a product in API responses (like a Laravel API Resource / Transformer).
// The global ClassSerializerInterceptor (app.module.ts) turns instances of this class into JSON:
// - @Exclude() on a field would hide it (used later for User.passwordHash).
// - @Expose() on a getter adds a computed field.
export class ProductEntity implements Product {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ example: 'Coffee mug' })
  name: string;

  @ApiProperty({ example: 4999, description: 'Price in cents (4999 = 49.99)' })
  priceCents: number;

  @ApiProperty({ example: 10 })
  stock: number;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  // Display-only price for clients. Money stays an integer in the database and in all math.
  @ApiProperty({
    example: '49.99',
    description: 'priceCents formatted for display',
  })
  @Expose()
  get price(): string {
    return (this.priceCents / 100).toFixed(2);
  }

  constructor(product: Product) {
    Object.assign(this, product);
  }
}
