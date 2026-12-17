import { Module } from '@nestjs/common';
import { CouponsModule } from '../coupons/coupons.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { OrderEventsController } from './order-events.controller';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

// Imports CouponsModule to get CouponsService (CouponsModule exports it).
// PrismaService and EventPublisher need no import: their modules are global.
// OrderEventsController is the order.created Kafka consumer; it uses NotificationsService.
@Module({
  imports: [CouponsModule, NotificationsModule],
  controllers: [OrdersController, OrderEventsController],
  providers: [OrdersService],
})
export class OrdersModule {}
