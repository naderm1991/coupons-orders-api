import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { User } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
import { CreateOrderDto } from './dto/create-order.dto';
import { OrderEntity } from './entities/order.entity';
import { OrdersService } from './orders.service';

// HTTP layer only. Every route needs a token (global JwtAuthGuard), and every route
// works on the caller's own orders: the user id comes from the token, never from the body.
@ApiTags('orders')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired token' })
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  @ApiCreatedResponse({ type: OrderEntity })
  @ApiBadRequestResponse({ description: 'Invalid body' })
  @ApiNotFoundResponse({
    description: 'A product or the coupon does not exist',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'reason: OUT_OF_STOCK or ORDER_TOO_LARGE, or a coupon reason (INACTIVE, EXPIRED, USAGE_LIMIT_REACHED, MIN_ORDER_NOT_MET)',
  })
  async create(
    @CurrentUser() user: User,
    @Body() dto: CreateOrderDto,
  ): Promise<OrderEntity> {
    return new OrderEntity(await this.ordersService.create(user.id, dto));
  }

  @Get()
  @ApiOkResponse({ type: OrderEntity, isArray: true })
  async findAll(@CurrentUser() user: User): Promise<OrderEntity[]> {
    const orders = await this.ordersService.findAllForUser(user.id);
    return orders.map((order) => new OrderEntity(order));
  }

  @Get(':id')
  @ApiOkResponse({ type: OrderEntity })
  @ApiBadRequestResponse({ description: 'Invalid id' })
  @ApiNotFoundResponse({ description: 'No such order for this user' })
  async findOne(
    @CurrentUser() user: User,
    @Param('id', ParseIdPipe) id: number,
  ): Promise<OrderEntity> {
    return new OrderEntity(
      await this.ordersService.findOneForUser(id, user.id),
    );
  }
}
