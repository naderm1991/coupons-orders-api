import {
  ClassSerializerInterceptor,
  Module,
  ValidationPipe,
} from '@nestjs/common';
import { APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { ProductsModule } from './products/products.module';

// The root module: Nest starts here and loads every imported feature module.
@Module({
  imports: [PrismaModule, ProductsModule],
  controllers: [AppController],
  providers: [
    AppService,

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
  ],
})
export class AppModule {}
