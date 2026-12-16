import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma, Product } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ProductsService } from './products.service';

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
