import { Module } from '@nestjs/common';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

// A module groups one feature: its controller (routes) and providers (services).
@Module({
  controllers: [ProductsController],
  providers: [ProductsService],
})
export class ProductsModule {}
