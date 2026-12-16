import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MAX_INT32 } from '../../common/constants';

// The shape of the request body for POST /api/v1/products.
// The global ValidationPipe (registered in app.module.ts) checks these rules before the controller runs.
export class CreateProductDto {
  @ApiProperty({ example: 'Coffee mug' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @ApiProperty({ example: 4999, description: 'Price in cents (4999 = 49.99)' })
  @IsInt()
  @Min(0)
  @Max(MAX_INT32) // the INTEGER column's limit: bigger numbers would be a 500
  priceCents: number;

  @ApiProperty({ example: 10, required: false, default: 0 })
  // Optional, but NOT nullable: skip the checks only when the field is missing.
  // (@IsOptional() would also let null through, and the column can't be null.)
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_INT32)
  stock?: number;
}
