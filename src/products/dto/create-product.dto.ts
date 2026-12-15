import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

// The shape of the request body for POST /products.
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
  priceCents: number;

  @ApiProperty({ example: 10, required: false, default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  stock?: number;
}
