import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

// Swagger UI at /docs (JSON at /docs-json), built from controllers, DTOs and entities.
export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Coupons & Orders API')
    .setDescription('Products, coupons and orders with race-safe coupon usage')
    .setVersion('0.2.0')
    .addBearerAuth() // the "Authorize" button: paste the token from POST /auth/login
    .build();

  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
}
