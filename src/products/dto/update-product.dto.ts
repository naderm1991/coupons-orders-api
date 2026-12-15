import { PartialType } from '@nestjs/swagger';
import { CreateProductDto } from './create-product.dto';

// Same fields and rules as create, but every field is optional (for PATCH).
export class UpdateProductDto extends PartialType(CreateProductDto) {}
