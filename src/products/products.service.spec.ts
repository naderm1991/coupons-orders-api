import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Product } from '@prisma/client';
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

  it('update does not write when the product is missing', async () => {
    prismaMock.product.findUnique.mockResolvedValue(null);

    await expect(service.update(999, { stock: 5 })).rejects.toThrow(
      NotFoundException,
    );
    expect(prismaMock.product.update).not.toHaveBeenCalled();
  });

  it('update changes only the sent fields', async () => {
    prismaMock.product.findUnique.mockResolvedValue(mug);
    prismaMock.product.update.mockResolvedValue({ ...mug, stock: 5 });

    await expect(service.update(1, { stock: 5 })).resolves.toMatchObject({
      stock: 5,
    });
    expect(prismaMock.product.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { stock: 5 },
    });
  });

  it('remove does not delete when the product is missing', async () => {
    prismaMock.product.findUnique.mockResolvedValue(null);

    await expect(service.remove(999)).rejects.toThrow(NotFoundException);
    expect(prismaMock.product.delete).not.toHaveBeenCalled();
  });

  it('remove deletes an existing product', async () => {
    prismaMock.product.findUnique.mockResolvedValue(mug);

    await service.remove(1);
    expect(prismaMock.product.delete).toHaveBeenCalledWith({
      where: { id: 1 },
    });
  });
});
