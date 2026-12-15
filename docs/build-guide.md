# Build guide: from an empty folder to this project

> Step 1 of the project: products API, PostgreSQL + Prisma, Swagger, validation, response serialization and e2e tests on a separate test database.
> Each later step (auth, coupons, orders) will add its own section.

Follow it top to bottom and you get exactly this project as of 2026-12-15. Every file shows its **full content**, so you can copy it as-is (typing it yourself is better for learning).

## Step 0. Tools (once per machine)

```bash
node -v              # Node 20+ (built with v22.15.0)
npm -v               # comes with Node (built with 10.9.2)
docker --version     # Docker Desktop must be installed and running
npm i -g @nestjs/cli # installs the `nest` command
nest --version       # check it worked
```

## Step 1. Create the folder and the starter project

```bash
mkdir -p ~/Projects                 # any folder you like
cd ~/Projects
nest new coupons-orders-api         # asks for a package manager: choose npm
cd coupons-orders-api
```

- `nest new` creates the folder, writes the starter files and runs `npm install` (takes 1–2 minutes). It is the NestJS version of `composer create-project laravel/laravel`.
- Starter files it creates:
  - `package.json`, `package-lock.json`, `node_modules/`: dependencies.
  - `nest-cli.json`, `tsconfig.json`, `tsconfig.build.json`: Nest and TypeScript settings.
  - `.eslintrc.js`, `.prettierrc`: lint and formatting rules.
  - `src/main.ts`, `src/app.module.ts`, `src/app.controller.ts`, `src/app.service.ts`, `src/app.controller.spec.ts`: a "Hello World!" app + its unit test.
  - `test/app.e2e-spec.ts`, `test/jest-e2e.json`: an e2e test for Hello World + its Jest config.
  - `README.md`: the generic NestJS readme.
- Check it runs:
  ```bash
  npm run start:dev                 # open http://localhost:3000 → "Hello World!"; stop with Ctrl+C
  ```

## Step 2. Git with your personal identity

```bash
git init                                            # only if the folder isn't a git repo yet (nest new usually does this)
git config user.email "you@example.com"             # this repo only, not global
git config user.name  "Your Name"
git config user.email                               # check
```

- No `--global`: other repos on the machine keep their own identity.

## Step 3. `.gitignore`

`nest new` normally creates one; this project didn't have it, so create it (or replace the generated one) with:

```gitignore
# dependencies and build output
node_modules/
dist/
coverage/

# secrets (commit .env.example instead)
.env

# editor / OS
.idea/
.vscode/
.DS_Store
*.log
```

## Step 4. Postgres in Docker

Create `docker-compose.yml`:

```yaml
services:
  postgres:
    image: postgres:16-alpine
    container_name: coupons_orders_db
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: app
      POSTGRES_DB: coupons_orders
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d coupons_orders"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  pgdata:
```

Create `.env.example` (committed) and copy it to `.env` (secret, not committed):

```env
PORT=3000
DATABASE_URL="postgresql://app:app@localhost:5432/coupons_orders?schema=public"
```

```bash
cp .env.example .env
docker compose up -d                # downloads postgres:16-alpine the first time
docker compose ps                   # wait until STATUS shows "(healthy)"
```

## Step 5. Prisma (database toolkit)

```bash
npm install --save-dev prisma@5.22.0
npm install @prisma/client@5.22.0
npx prisma init --datasource-provider postgresql   # creates prisma/schema.prisma (and a .env if missing)
```

Replace `prisma/schema.prisma` with:

```prisma
// This is your Prisma schema file,
// learn more about it in the docs: https://pris.ly/d/prisma-schema

// Looking for ways to speed up your queries, or scale easily with your serverless or edge functions?
// Try Prisma Accelerate: https://pris.ly/cli/accelerate-init

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model Product {
  id         Int      @id @default(autoincrement())
  name       String
  priceCents Int      // money as whole cents: never a float
  stock      Int      @default(0)
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt
}
```

Create the table:

```bash
npx prisma migrate dev --name create_products_table
```

- Writes `prisma/migrations/20261214184950_create_products_table/migration.sql`, runs it on `coupons_orders`, and generates the typed client. The generated SQL:

```sql
-- CreateTable
CREATE TABLE "Product" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);
```

- Ignore the "upgrade to Prisma 6/7" notice: version 5 is pinned on purpose.
- **Naming rule:** name every migration after what it does to which table, like Laravel: `create_products_table`, `create_users_table`, `add_sku_to_products_table`. The number in front is the UTC timestamp (`20261214184950` = 14 Dec 2026 18:49:50 UTC) and keeps migrations in order.
- **Renaming a migration later:** only before it is committed/shared, and you must also update Prisma's record of it, or Prisma will want to reset the database:
  ```bash
  mv prisma/migrations/<old> prisma/migrations/<new>
  docker exec coupons_orders_db psql -U app -d coupons_orders \
    -c "UPDATE _prisma_migrations SET migration_name='<new>' WHERE migration_name='<old>';"
  npx prisma migrate status   # → "Database schema is up to date!"
  ```
  (This migration was first created as `..._init` and renamed this way.) After a migration is committed, never rename or edit it; add a new one instead.

## Step 6. Swagger and validation packages

```bash
npm install @nestjs/swagger@7.4.2 class-validator@0.14.1 class-transformer@0.5.1
```

## Step 7. Shared database client

```bash
mkdir -p src/prisma
```

`src/prisma/prisma.service.ts`:

```ts
import { Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

// One shared database client for the whole app.
// @Injectable() lets Nest create it once and inject it wherever it is needed.
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  async onModuleInit() {
    await this.$connect();
  }
}
```

`src/prisma/prisma.module.ts`:

```ts
import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

// @Global() so every feature module can inject PrismaService without importing this module.
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
```

## Step 8. Products: data in (DTOs)

```bash
mkdir -p src/products/dto src/products/entities
```

`src/products/dto/create-product.dto.ts`:

```ts
import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

// The shape of the request body for POST /products.
// The global ValidationPipe (registered in app.module.ts) checks these rules before the controller runs.
export class CreateProductDto {
  @ApiProperty({ example: 'Coffee mug' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @ApiProperty({ example: 4999, description: 'Price in cents (4999 = 49.99)' })
  @IsInt()
  @Min(0)
  priceCents: number;

  @ApiProperty({ example: 10, required: false, default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  stock?: number;
}
```

`src/products/dto/update-product.dto.ts`:

```ts
import { PartialType } from '@nestjs/swagger';
import { CreateProductDto } from './create-product.dto';

// Same fields and rules as create, but every field is optional (for PATCH).
export class UpdateProductDto extends PartialType(CreateProductDto) {}
```

## Step 9. Products: data out (entity)

`src/products/entities/product.entity.ts`:

```ts
import { ApiProperty } from '@nestjs/swagger';
import { Product } from '@prisma/client';
import { Expose } from 'class-transformer';

// The shape of a product in API responses (like a Laravel API Resource / Transformer).
// The global ClassSerializerInterceptor (app.module.ts) turns instances of this class into JSON:
// - @Exclude() on a field would hide it (used later for User.passwordHash).
// - @Expose() on a getter adds a computed field.
export class ProductEntity implements Product {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ example: 'Coffee mug' })
  name: string;

  @ApiProperty({ example: 4999, description: 'Price in cents (4999 = 49.99)' })
  priceCents: number;

  @ApiProperty({ example: 10 })
  stock: number;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  // Display-only price for clients. Money stays an integer in the database and in all math.
  @ApiProperty({
    example: '49.99',
    description: 'priceCents formatted for display',
  })
  @Expose()
  get price(): string {
    return (this.priceCents / 100).toFixed(2);
  }

  constructor(product: Product) {
    Object.assign(this, product);
  }
}
```

## Step 10. Products: service, controller, module

`src/products/products.service.ts`:

```ts
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';

// Business logic and database access for products. No HTTP details here.
@Injectable()
export class ProductsService {
  // Dependency injection: Nest passes in the shared PrismaService.
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateProductDto) {
    return this.prisma.product.create({ data: dto });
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

  async update(id: number, dto: UpdateProductDto) {
    await this.findOne(id); // 404 if it does not exist
    return this.prisma.product.update({ where: { id }, data: dto });
  }

  async remove(id: number) {
    await this.findOne(id);
    await this.prisma.product.delete({ where: { id } });
  }
}
```

`src/products/products.controller.ts`:

```ts
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { ProductEntity } from './entities/product.entity';
import { ProductsService } from './products.service';

// HTTP layer only: maps routes to service calls and wraps results in the response entity.
// No business logic here.
@ApiTags('products')
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post()
  @ApiCreatedResponse({ type: ProductEntity })
  @ApiBadRequestResponse({ description: 'Invalid body' })
  async create(@Body() dto: CreateProductDto): Promise<ProductEntity> {
    return new ProductEntity(await this.productsService.create(dto));
  }

  @Get()
  @ApiOkResponse({ type: ProductEntity, isArray: true })
  async findAll(): Promise<ProductEntity[]> {
    const products = await this.productsService.findAll();
    return products.map((product) => new ProductEntity(product));
  }

  // ParseIntPipe turns "5" into 5, and returns 400 for "abc".
  @Get(':id')
  @ApiOkResponse({ type: ProductEntity })
  @ApiNotFoundResponse({ description: 'Product not found' })
  async findOne(@Param('id', ParseIntPipe) id: number): Promise<ProductEntity> {
    return new ProductEntity(await this.productsService.findOne(id));
  }

  @Patch(':id')
  @ApiOkResponse({ type: ProductEntity })
  @ApiNotFoundResponse({ description: 'Product not found' })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateProductDto,
  ): Promise<ProductEntity> {
    return new ProductEntity(await this.productsService.update(id, dto));
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'Product not found' })
  remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    return this.productsService.remove(id);
  }
}
```

`src/products/products.module.ts`:

```ts
import { Module } from '@nestjs/common';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

// A module groups one feature: its controller (routes) and providers (services).
@Module({
  controllers: [ProductsController],
  providers: [ProductsService],
})
export class ProductsModule {}
```

- Shortcut for later features (coupons, orders): `nest g resource coupons` → choose "REST API" → generates module, controller, service, DTOs and entity in one go. You wrote them by hand once to learn what each does.

## Step 11. Wire everything up

`src/app.module.ts` (replace the generated one):

```ts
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
```

`src/swagger.ts` (new):

```ts
import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

// Swagger UI at /docs (JSON at /docs-json), built from controllers, DTOs and entities.
export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Coupons & Orders API')
    .setDescription('Products, coupons and orders with race-safe coupon usage')
    .setVersion('0.1.0')
    .build();

  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
}
```

`src/main.ts` (replace the generated one):

```ts
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { setupSwagger } from './swagger';

// Entry point: only starts the app. Global behaviour (validation, serialization,
// later filters and guards) is registered in AppModule so tests get it too.
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  setupSwagger(app);
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
```

Run it:

```bash
npm run build
npm run start:dev                   # http://localhost:3000/docs → Swagger
```

Try it from a second terminal:

```bash
curl -s -X POST localhost:3000/products -H 'content-type: application/json' \
  -d '{"name":"Coffee mug","priceCents":4999,"stock":10}'
# → 201 {"id":1,"name":"Coffee mug","priceCents":4999,"stock":10,...,"price":"49.99"}

curl -s -X POST localhost:3000/products -H 'content-type: application/json' \
  -d '{"name":"","priceCents":49.99,"hack":1}'
# → 400 ["property hack should not exist","name should not be empty","priceCents must be an integer number"]

curl -s localhost:3000/products/999
# → 404 {"message":"Product 999 not found",...}
```

## Step 12. Separate test database + e2e tests

```bash
npm install --save-dev dotenv-cli@7.4.2
```

`.env.test` (committed):

```env
# Test database only. Wiped and rebuilt before every e2e run (npm run test:e2e).
# Safe to commit: local Docker credentials, same as .env.example.
DATABASE_URL="postgresql://app:app@localhost:5432/coupons_orders_test?schema=public"
```

`test/setup-e2e.ts`:

```ts
// Runs before the e2e tests (see jest-e2e.json "setupFiles").
// Safety net: never run e2e tests against a database that isn't a test database.
const url = process.env.DATABASE_URL ?? '';

if (!url.includes('_test')) {
  throw new Error(
    `Refusing to run e2e tests: DATABASE_URL is not a test database (${url.replace(/\/\/.*@/, '//***@')}). ` +
      'Run them with "npm run test:e2e", which loads .env.test.',
  );
}
```

`test/jest-e2e.json` (replace the generated one):

```json
{
  "moduleFileExtensions": [
    "js",
    "json",
    "ts"
  ],
  "rootDir": ".",
  "testEnvironment": "node",
  "testRegex": ".e2e-spec.ts$",
  "transform": {
    "^.+\\.(t|j)s$": "ts-jest"
  },
  "setupFiles": [
    "<rootDir>/setup-e2e.ts"
  ],
  "maxWorkers": 1
}
```

In `package.json` → `"scripts"`, replace the `test:e2e` line with these two:

```json
"test:e2e": "npm run db:test:reset && dotenv -e .env.test -- jest --config ./test/jest-e2e.json",
"db:test:reset": "dotenv -e .env.test -- prisma migrate reset --force --skip-seed"
```

`test/products.e2e-spec.ts`:

```ts
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';

// Builds the app from AppModule only (main.ts is NOT run), so these tests prove
// that global validation and serialization come from AppModule.
describe('Products (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects an invalid body with 400 (global ValidationPipe)', async () => {
    const res = await request(app.getHttpServer())
      .post('/products')
      .send({ name: '', priceCents: 49.99, hack: 1 })
      .expect(400);

    expect(res.body.message).toEqual(
      expect.arrayContaining([
        'property hack should not exist',
        'name should not be empty',
        'priceCents must be an integer number',
      ]),
    );
  });

  it('returns 404 for a missing product', async () => {
    await request(app.getHttpServer()).get('/products/999999').expect(404);
  });

  it('creates a product with default stock 0 and a computed price (global ClassSerializerInterceptor)', async () => {
    const created = await request(app.getHttpServer())
      .post('/products')
      .send({ name: 'Test pen', priceCents: 250 })
      .expect(201);

    expect(created.body).toMatchObject({
      name: 'Test pen',
      priceCents: 250,
      stock: 0,
      price: '2.50',
    });

    const fetched = await request(app.getHttpServer())
      .get(`/products/${created.body.id}`)
      .expect(200);

    expect(fetched.body.price).toBe('2.50');
  });
});
```

## Step 13. Check everything

```bash
npm run lint                 # no errors
npm test                     # unit tests (no database needed)
npm run test:e2e             # resets coupons_orders_test, then e2e tests (Docker must be running)
npx prisma studio            # optional: browse the data in the browser
```

Expected on 2026-12-15: lint clean, unit tests 1 passed, e2e 4 passed (3 products + the Hello World starter test).

## Step 14. Look at the data in DBeaver (optional)

New Database Connection → **PostgreSQL** (standard driver) → Host `localhost`, Port `5432`, Database `coupons_orders`, User `app`, Password `app` → Test Connection → Finish. Table: Databases → coupons_orders → Schemas → public → Tables → **Product** → Data tab. In SQL, quote the name: `SELECT * FROM "Product";`

## Still to do in step 1 (roadmap)
- [ ] Bind Postgres to this machine only: `"127.0.0.1:5432:5432"` in `docker-compose.yml`
- [ ] Delete the Hello World files (`app.controller.ts`, `app.service.ts`, `app.controller.spec.ts`, `test/app.e2e-spec.ts`) and remove them from `app.module.ts`
- [ ] Unit test for `ProductsService` with a fake Prisma
- [ ] First git commit + push to a personal GitHub repo
