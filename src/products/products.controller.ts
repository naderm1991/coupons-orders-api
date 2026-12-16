import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AdminOnly } from '../auth/decorators/admin-only.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { ProductEntity } from './entities/product.entity';
import { ProductsService } from './products.service';

// HTTP layer only: maps routes to service calls and wraps results in the response entity.
// No business logic here. Reading is public; creating, changing and deleting are admin-only.
@ApiTags('products')
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post()
  @AdminOnly()
  @ApiCreatedResponse({ type: ProductEntity })
  @ApiBadRequestResponse({ description: 'Invalid body' })
  async create(@Body() dto: CreateProductDto): Promise<ProductEntity> {
    return new ProductEntity(await this.productsService.create(dto));
  }

  @Public()
  @Get()
  @ApiOkResponse({ type: ProductEntity, isArray: true })
  async findAll(): Promise<ProductEntity[]> {
    const products = await this.productsService.findAll();
    return products.map((product) => new ProductEntity(product));
  }

  // ParseIdPipe turns "5" into 5, and returns 400 for "abc", "0" or ids too big for the column.
  @Public()
  @Get(':id')
  @ApiOkResponse({ type: ProductEntity })
  @ApiBadRequestResponse({ description: 'Invalid id' })
  @ApiNotFoundResponse({ description: 'Product not found' })
  async findOne(@Param('id', ParseIdPipe) id: number): Promise<ProductEntity> {
    return new ProductEntity(await this.productsService.findOne(id));
  }

  @Patch(':id')
  @AdminOnly()
  @ApiOkResponse({ type: ProductEntity })
  @ApiBadRequestResponse({ description: 'Invalid id or body' })
  @ApiNotFoundResponse({ description: 'Product not found' })
  async update(
    @Param('id', ParseIdPipe) id: number,
    @Body() dto: UpdateProductDto,
  ): Promise<ProductEntity> {
    return new ProductEntity(await this.productsService.update(id, dto));
  }

  @Delete(':id')
  @AdminOnly()
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiBadRequestResponse({ description: 'Invalid id' })
  @ApiNotFoundResponse({ description: 'Product not found' })
  remove(@Param('id', ParseIdPipe) id: number): Promise<void> {
    return this.productsService.remove(id);
  }
}
