import { Module } from '@nestjs/common';
import { ProductEventsController } from './product-events.controller';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

// A module groups one feature: its controller (routes) and providers (services).
// ProductEventsController handles Kafka events instead of HTTP requests.
@Module({
  controllers: [ProductsController, ProductEventsController],
  providers: [ProductsService],
})
export class ProductsModule {}
