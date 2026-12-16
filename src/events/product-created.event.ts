import { randomUUID } from 'node:crypto';
import { Product } from '@prisma/client';
import { TOPICS } from './kafka.config';

// The message written to the "product.created" topic.
// An event is a FACT about the past ("a product was created"), not a command.
// Consumers depend on this shape, so changing it is a breaking change: bump `version`.
export interface ProductCreatedEvent {
  eventId: string; // unique per event, so consumers can skip a duplicate delivery
  eventType: typeof TOPICS.productCreated;
  version: 1;
  occurredAt: string; // ISO date
  data: {
    id: number;
    name: string;
    priceCents: number;
    stock: number;
    createdAt: string;
  };
}

export function productCreatedEvent(product: Product): ProductCreatedEvent {
  return {
    eventId: randomUUID(),
    eventType: TOPICS.productCreated,
    version: 1,
    occurredAt: new Date().toISOString(),
    data: {
      id: product.id,
      name: product.name,
      priceCents: product.priceCents,
      stock: product.stock,
      createdAt: product.createdAt.toISOString(),
    },
  };
}
