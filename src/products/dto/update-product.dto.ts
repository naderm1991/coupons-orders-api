import { PartialType } from '@nestjs/swagger';
import { CreateProductDto } from './create-product.dto';

// Same fields and rules as create, but every field is optional (for PATCH).
// skipNullProperties: false → a missing field is skipped, but null is still
// validated (and rejected): {"name": null} is a 400, not a database error.
export class UpdateProductDto extends PartialType(CreateProductDto, {
  skipNullProperties: false,
}) {}
