import { Logger, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma, Product } from '@prisma/client';
import { EventPublisher } from '../../../src/events/event-publisher';
import { PrismaService } from '../../../src/prisma/prisma.service';
import { ProductsService } from '../../../src/products/products.service';

// Unit test: ProductsService alone, with a fake Prisma (no database).
// Dependency injection makes this possible: the test gives Nest a fake
// object to inject wherever PrismaService is asked for.
describe('ProductsService', () => {
  let service: ProductsService;

  const prismaMock = {
    product: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };

  // Fake publisher: lets tests check which event was sent, without Kafka.
  const eventsMock = { publish: jest.fn() };

  const mug: Product = {
    id: 1,
    name: 'Coffee mug',
    priceCents: 4999,
    stock: 10,
    createdAt: new Date('2026-12-15T00:00:00Z'),
    updatedAt: new Date('2026-12-15T00:00:00Z'),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const moduleRef = await Test.createTestingModule({
      providers: [
        ProductsService,
        { provide: PrismaService, useValue: prismaMock }, // swap the real DB for the fake
        { provide: EventPublisher, useValue: eventsMock }, // and Kafka for a fake
      ],
    }).compile();

    service = moduleRef.get(ProductsService);
  });

  it('create saves the DTO as-is and returns the new product', async () => {
    const dto = { name: 'Coffee mug', priceCents: 4999, stock: 10 };
    prismaMock.product.create.mockResolvedValue(mug);

    await expect(service.create(dto)).resolves.toEqual(mug);
    expect(prismaMock.product.create).toHaveBeenCalledWith({ data: dto });
  });

  it('create publishes product.created, keyed by the product id', async () => {
    prismaMock.product.create.mockResolvedValue(mug);
    eventsMock.publish.mockResolvedValue(undefined);

    await service.create({ name: 'Coffee mug', priceCents: 4999, stock: 10 });

    expect(eventsMock.publish).toHaveBeenCalledTimes(1);
    expect(eventsMock.publish).toHaveBeenCalledWith(
      'product.created',
      '1', // key = product id → all events of product 1 go to one partition
      expect.objectContaining({
        eventId: expect.any(String),
        eventType: 'product.created',
        version: 1,
        data: {
          id: 1,
          name: 'Coffee mug',
          priceCents: 4999,
          stock: 10,
          createdAt: '2026-12-15T00:00:00.000Z',
        },
      }),
    );
  });

  it('create still returns the saved product when publishing fails (no 500, no duplicate on retry)', async () => {
    prismaMock.product.create.mockResolvedValue(mug);
    eventsMock.publish.mockRejectedValue(new Error('Kafka is down'));
    const logError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    await expect(
      service.create({ name: 'Coffee mug', priceCents: 4999, stock: 10 }),
    ).resolves.toEqual(mug);
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('Kafka is down'),
    );
    logError.mockRestore();
  });

  it('create does not publish when saving fails', async () => {
    prismaMock.product.create.mockRejectedValue(new Error('DB down'));

    await expect(
      service.create({ name: 'Coffee mug', priceCents: 4999, stock: 10 }),
    ).rejects.toThrow('DB down');
    expect(eventsMock.publish).not.toHaveBeenCalled();
  });

  it('findAll asks for products ordered by id', async () => {
    prismaMock.product.findMany.mockResolvedValue([mug]);

    await expect(service.findAll()).resolves.toEqual([mug]);
    expect(prismaMock.product.findMany).toHaveBeenCalledWith({
      orderBy: { id: 'asc' },
    });
  });

  it('findOne returns the product when it exists', async () => {
    prismaMock.product.findUnique.mockResolvedValue(mug);

    await expect(service.findOne(1)).resolves.toEqual(mug);
  });

  it('findOne throws NotFoundException (404) when the product is missing', async () => {
    prismaMock.product.findUnique.mockResolvedValue(null); // "DB found nothing"

    await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
  });

  it('update writes in one query (no separate existence check)', async () => {
    prismaMock.product.update.mockResolvedValue({ ...mug, stock: 5 });

    await expect(service.update(1, { stock: 5 })).resolves.toMatchObject({
      stock: 5,
    });
    expect(prismaMock.product.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { stock: 5 },
    });
    expect(prismaMock.product.findUnique).not.toHaveBeenCalled();
  });

  it('update passes Prisma\'s "not found" error on (the global filter turns it into 404)', async () => {
    const notFound = new Prisma.PrismaClientKnownRequestError('not found', {
      code: 'P2025',
      clientVersion: 'test',
    });
    prismaMock.product.update.mockRejectedValue(notFound);

    await expect(service.update(999, { stock: 5 })).rejects.toBe(notFound);
  });

  it('remove deletes in one query', async () => {
    prismaMock.product.delete.mockResolvedValue(mug);

    await service.remove(1);
    expect(prismaMock.product.delete).toHaveBeenCalledWith({
      where: { id: 1 },
    });
    expect(prismaMock.product.findUnique).not.toHaveBeenCalled();
  });
});
