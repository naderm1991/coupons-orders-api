import { ApiProperty } from '@nestjs/swagger';
import { ProductEntity } from '../../products/entities/product.entity';
import { NewProductsSummary } from '../notifications.service';

// "You have N new products" + the newest few, for a badge and a preview strip.
export class NewProductsSummaryEntity {
  @ApiProperty({
    example: 5,
    description: 'In-stock products added since `since`',
  })
  count: number;

  @ApiProperty({
    description: 'Last time the user opened New Arrivals, or account creation',
  })
  since: Date;

  @ApiProperty({
    type: [ProductEntity],
    description: 'Newest first, at most 5',
  })
  latest: ProductEntity[];

  constructor(summary: NewProductsSummary) {
    this.count = summary.count;
    this.since = summary.since;
    this.latest = summary.latest.map((product) => new ProductEntity(product));
  }
}
