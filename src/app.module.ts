import {
  ClassSerializerInterceptor,
  Module,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { AuthModule } from './auth/auth.module';
import { CouponsModule } from './coupons/coupons.module';
import { validateEnv } from './config/env.validation';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';
import { EventsModule } from './events/events.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OrdersModule } from './orders/orders.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProductsModule } from './products/products.module';

// The root module: Nest starts here and loads every imported feature module.
@Module({
  imports: [
    // Reads .env into ConfigService and checks it at startup (validateEnv).
    // In tests (NODE_ENV=test, set by Jest) .env is skipped: values come from .env.test.
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      ignoreEnvFile: process.env.NODE_ENV === 'test',
    }),
    PrismaModule,
    EventsModule, // EventPublisher for Kafka events (skipped when KAFKA_BROKERS is unset)
    AuthModule, // also registers the global guards (JwtAuthGuard, AdminGuard)
    ProductsModule,
    CouponsModule,
    OrdersModule,
    NotificationsModule, // GET /notifications (+ /new-products); order notifications come from the order.created consumer
  ],
  providers: [
    // Global pipe: validate every request body against its DTO.
    // whitelist: drop fields the DTO does not declare.
    // forbidNonWhitelisted: return 400 if the client sends unknown fields.
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    },

    // Global interceptor: shape every response through its entity class
    // (@Exclude / @Expose), like Laravel running an API Resource on the way out.
    { provide: APP_INTERCEPTOR, useClass: ClassSerializerInterceptor },

    // Global filter: known Prisma errors → 404 / 409 instead of 500
    // (record not found, duplicate unique value, foreign key still in use).
    { provide: APP_FILTER, useClass: PrismaExceptionFilter },
  ],
})
export class AppModule {}
