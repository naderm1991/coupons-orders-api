import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { User } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { NewProductsSummaryEntity } from './entities/new-products-summary.entity';
import { NotificationEntity } from './entities/notification.entity';
import { NotificationsService } from './notifications.service';

// Every route works on the caller's own data (user from the token).
@ApiTags('notifications')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired token' })
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  // Personal notifications ("Order #42 confirmed ..."), newest first, up to 50.
  // Written by the order.created Kafka consumer, not by an HTTP route.
  @Get()
  @ApiOkResponse({ type: NotificationEntity, isArray: true })
  async findAll(@CurrentUser() user: User): Promise<NotificationEntity[]> {
    const notifications = await this.notificationsService.findForUser(user.id);
    return notifications.map((n) => new NotificationEntity(n));
  }

  // "You have N new products" (badge) + the newest 5. Counted now, nothing stored per user.
  @Get('new-products')
  @ApiOkResponse({ type: NewProductsSummaryEntity })
  async newProducts(
    @CurrentUser() user: User,
  ): Promise<NewProductsSummaryEntity> {
    return new NewProductsSummaryEntity(
      await this.notificationsService.newProductsSummary(user),
    );
  }

  // The customer opened New Arrivals: reset the counter to 0.
  @Post('new-products/seen')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Counter reset' })
  markNewProductsSeen(@CurrentUser() user: User): Promise<void> {
    return this.notificationsService.markNewProductsSeen(user.id);
  }
}
