import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventPublisher } from '../events/event-publisher';
import { TOPICS } from '../events/kafka.config';
import { productCreatedEvent } from '../events/product-created.event';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';

// Business logic and database access for products. No HTTP details here.
@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  // Dependency injection: Nest passes in the shared PrismaService and EventPublisher.
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventPublisher,
  ) {}

  // 1. Save the product. 2. Publish "product.created" to Kafka, keyed by product id
  //    (all events of one product land on one partition, in order).
  // This service doesn't know who reads the event (see ProductEventsController).
  async create(dto: CreateProductDto) {
    const product = await this.prisma.product.create({ data: dto });

    // The product is already saved. If Kafka fails here, returning a 500 would make the
    // client retry and create a duplicate product, so we log the error and still return 201.
    // Trade-off: that event is lost. The fix is the "transactional outbox" pattern:
    // save the event in the same DB transaction, and a worker publishes it later.
    try {
      await this.events.publish(
        TOPICS.productCreated,
        String(product.id),
        productCreatedEvent(product),
      );
    } catch (error) {
      this.logger.error(
        `Product ${product.id} saved, but publishing ${TOPICS.productCreated} failed: ${(error as Error).message}`,
      );
    }

    return product;
  }

  findAll() {
    return this.prisma.product.findMany({ orderBy: { id: 'asc' } });
  }

  async findOne(id: number) {
    const product = await this.prisma.product.findUnique({ where: { id } });
    if (!product) {
      throw new NotFoundException(`Product ${id} not found`);
    }
    return product;
  }

  // One query each: no "check, then write" race. If the row is missing,
  // Prisma throws P2025 and the global PrismaExceptionFilter returns 404.
  update(id: number, dto: UpdateProductDto) {
    return this.prisma.product.update({ where: { id }, data: dto });
  }

  async remove(id: number): Promise<void> {
    await this.prisma.product.delete({ where: { id } });
  }
}
