import { Module } from '@nestjs/common';
import { CouponsModule } from '../coupons/coupons.module';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

// Imports CouponsModule to get CouponsService (CouponsModule exports it).
// PrismaService needs no import: PrismaModule is global.
@Module({
  imports: [CouponsModule],
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}
