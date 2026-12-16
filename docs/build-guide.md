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
      - "127.0.0.1:5432:5432"   # only this machine can connect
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

- `"127.0.0.1:5432:5432"`: Postgres is reachable only from this machine, not from other devices on your network (`"5432:5432"` would listen on every network interface).

Create `.env.example` (committed) and copy it to `.env` (secret, not committed):

```env
PORT=3000
DATABASE_URL="postgresql://app:app@localhost:5432/coupons_orders?schema=public"
```

```bash
cp .env.example .env
docker compose up -d                # downloads postgres:16-alpine the first time
docker compose ps                   # wait until STATUS shows "(healthy)"; PORTS shows 127.0.0.1:5432->5432
```

## Step 5. Prisma (database toolkit)

```bash
npm install --save-dev prisma@5.22.0
npm install @prisma/client@5.22.0
npx prisma init --datasource-provider postgresql   # creates prisma/schema.prisma (and a .env if missing)
```

Replace `prisma/schema.prisma` with (Step 13 later limits `name` to 200 characters):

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

Unit test with a fake Prisma, `src/products/products.service.spec.ts`:

```ts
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
```

```bash
npm test                    # 8 passed, no database needed
```

- Shortcut for later features (coupons, orders): `nest g resource coupons` → choose "REST API" → generates module, controller, service, DTOs and entity in one go. You wrote them by hand once to learn what each does.

## Step 11. Wire everything up

Delete the starter Hello World files (and their test), they are not part of the API:

```bash
rm src/app.controller.ts src/app.service.ts src/app.controller.spec.ts test/app.e2e-spec.ts
```

`src/app.module.ts` (replace the generated one):

```ts
import {
  ClassSerializerInterceptor,
  Module,
  ValidationPipe,
} from '@nestjs/common';
import { APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { PrismaModule } from './prisma/prisma.module';
import { ProductsModule } from './products/products.module';

// The root module: Nest starts here and loads every imported feature module.
@Module({
  imports: [PrismaModule, ProductsModule],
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
  ],
})
export class AppModule {}
```

`src/app.setup.ts` (new): app-level settings shared by `main.ts` and the e2e tests:

```ts
import { INestApplication, VersioningType } from '@nestjs/common';

// App-level settings that can't live in a module (Nest only sets them on the app).
// Called by main.ts AND by the e2e tests, so tests use the same URLs as the real app.
export function configureApp(app: INestApplication): void {
  // Every route starts with /api.
  app.setGlobalPrefix('api');

  // URI versioning: /api/v1/products. Routes are v1 unless they say otherwise,
  // so a breaking change can later add @Version('2') to one route or controller
  // and serve /api/v2/... next to the unchanged /api/v1/...
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
}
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
import { configureApp } from './app.setup';
import { setupSwagger } from './swagger';

// Entry point: only starts the app. Global behaviour (validation, serialization,
// later filters and guards) is registered in AppModule so tests get it too.
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  setupSwagger(app);
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
```

Run it:

```bash
npm run build
npm run start:dev                   # try http://localhost:3000/api/v1/products · Swagger: http://localhost:3000/docs
```

Try it from a second terminal:

```bash
curl -s -X POST localhost:3000/api/v1/products -H 'content-type: application/json' \
  -d '{"name":"Coffee mug","priceCents":4999,"stock":10}'
# → 201 {"id":1,"name":"Coffee mug","priceCents":4999,"stock":10,...,"price":"49.99"}

curl -s -X POST localhost:3000/api/v1/products -H 'content-type: application/json' \
  -d '{"name":"","priceCents":49.99,"hack":1}'
# → 400 ["property hack should not exist","name should not be empty","priceCents must be an integer number"]

curl -s localhost:3000/api/v1/products/999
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

`test/assert-test-db.ts` (new): the guard, checked on the database **name**:

```ts
// Safety net: refuse to touch a database whose NAME doesn't end in "_test".
// Used twice:
//   1. by `npm run db:test:reset`, BEFORE `prisma migrate reset` wipes anything
//   2. by setup-e2e.ts, before the e2e tests run
export function assertTestDatabase(url: string | undefined): void {
  let dbName = '';
  try {
    dbName = new URL(url ?? '').pathname.slice(1); // "/coupons_orders_test" → "coupons_orders_test"
  } catch {
    // not a valid URL → dbName stays empty → refused below
  }

  if (!dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to continue: database "${dbName || '(none)'}" is not a test database ` +
        '(its name must end in "_test"). Run e2e tests with "npm run test:e2e", which loads .env.test.',
    );
  }
}

// When run directly (ts-node test/assert-test-db.ts), check the current DATABASE_URL.
if (require.main === module) {
  try {
    assertTestDatabase(process.env.DATABASE_URL);
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
```

`test/setup-e2e.ts`:

```ts
// Runs before the e2e tests (see jest-e2e.json "setupFiles").
// Second safety net: the first one runs before the database reset (npm run db:test:guard).
import { assertTestDatabase } from './assert-test-db';

assertTestDatabase(process.env.DATABASE_URL);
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

In `package.json` → `"scripts"`, replace the `test:e2e` line with these three:

```json
"test:e2e": "npm run db:test:reset && dotenv -o -e .env.test -- jest --config ./test/jest-e2e.json",
"db:test:guard": "dotenv -o -e .env.test -- ts-node test/assert-test-db.ts",
"db:test:reset": "npm run db:test:guard && dotenv -o -e .env.test -- prisma migrate reset --force --skip-seed"
```

- `-o` (override): `.env.test` wins even if your terminal already has a `DATABASE_URL` exported. Without it, dotenv keeps the shell's value, and the reset could wipe the dev database.
- `db:test:guard` runs **before** `prisma migrate reset`, so a wrong URL stops before anything is deleted. `setup-e2e.ts` checks again before the tests.

`test/products.e2e-spec.ts`:

```ts
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';

// Builds the app from AppModule (main.ts is NOT run) + configureApp (URL prefix + versioning),
// so these tests prove global validation and serialization come from AppModule.
describe('Products (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app); // same prefix + versioning as the real app
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects an invalid body with 400 (global ValidationPipe)', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/products')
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

  it('serves routes only under /api/v1 (old and unversioned paths are 404)', async () => {
    const server = app.getHttpServer();
    await request(server).get('/api/v1/products').expect(200);
    await request(server).get('/products').expect(404);
    await request(server).get('/api/products').expect(404);
  });

  it('returns 404 for a missing product', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/products/999999')
      .expect(404);
  });

  it('creates a product with default stock 0 and a computed price (global ClassSerializerInterceptor)', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/products')
      .send({ name: 'Test pen', priceCents: 250 })
      .expect(201);

    expect(created.body).toMatchObject({
      name: 'Test pen',
      priceCents: 250,
      stock: 0,
      price: '2.50',
    });

    const fetched = await request(app.getHttpServer())
      .get(`/api/v1/products/${created.body.id}`)
      .expect(200);

    expect(fetched.body.price).toBe('2.50');
  });
});
```

## Step 13. Hardening: bad input is a 400, never a 500

A code review found requests that crashed with **500** instead of a clear 4xx: `null` in a PATCH, numbers too big for an `INTEGER` column, huge ids, and a race between two DELETEs. This step fixes them at 4 levels: DTO, id pipe, a global Prisma error filter, and database constraints.

```bash
mkdir -p src/common/pipes src/common/filters
npm i -D @types/express@^4.17.21     # match Express 4, which NestJS 10 runs on
```

`src/common/constants.ts` (new):

```ts
// Largest value a Postgres INTEGER (INT4, 32-bit signed) column can hold.
// Used to reject too-large numbers with a 400 before they reach the database.
export const MAX_INT32 = 2_147_483_647;
```

`src/products/dto/create-product.dto.ts` (replace): `@Max` on numbers, and `stock` is optional but **not nullable**:

```ts
import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MAX_INT32 } from '../../common/constants';

// The shape of the request body for POST /api/v1/products.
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
  @Max(MAX_INT32) // the INTEGER column's limit: bigger numbers would be a 500
  priceCents: number;

  @ApiProperty({ example: 10, required: false, default: 0 })
  // Optional, but NOT nullable: skip the checks only when the field is missing.
  // (@IsOptional() would also let null through, and the column can't be null.)
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_INT32)
  stock?: number;
}
```

`src/products/dto/update-product.dto.ts` (replace):

```ts
import { PartialType } from '@nestjs/swagger';
import { CreateProductDto } from './create-product.dto';

// Same fields and rules as create, but every field is optional (for PATCH).
// skipNullProperties: false → a missing field is skipped, but null is still
// validated (and rejected): {"name": null} is a 400, not a database error.
export class UpdateProductDto extends PartialType(CreateProductDto, {
  skipNullProperties: false,
}) {}
```

`src/common/pipes/parse-id.pipe.ts` (new): replaces `ParseIntPipe` for ids:

```ts
import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { MAX_INT32 } from '../constants';

// Like ParseIntPipe, but only accepts ids that can exist in an INTEGER id column:
// whole numbers from 1 to 2147483647. Anything else is a 400, not a database error (500).
@Injectable()
export class ParseIdPipe implements PipeTransform<string, number> {
  transform(value: string): number {
    const id = Number(value);

    if (!/^\d+$/.test(value) || id < 1 || id > MAX_INT32) {
      throw new BadRequestException(
        `id must be a whole number from 1 to ${MAX_INT32}`,
      );
    }
    return id;
  }
}
```

`src/common/filters/prisma-exception.filter.ts` (new):

```ts
import {
  ArgumentsHost,
  Catch,
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '@prisma/client';

// Turns known Prisma errors into proper HTTP responses instead of a 500.
// Registered globally in AppModule (APP_FILTER), so every module gets it.
// Error codes: https://www.prisma.io/docs/orm/reference/error-reference
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter extends BaseExceptionFilter {
  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const httpError = this.toHttpException(error);

    // Known code → send the 404/409; unknown code → Nest's default 500.
    super.catch(httpError ?? error, host);
  }

  private toHttpException(
    error: Prisma.PrismaClientKnownRequestError,
  ): HttpException | null {
    const model = (error.meta?.modelName as string | undefined) ?? 'Record';

    switch (error.code) {
      case 'P2025': // record to update/delete was not found
        return new NotFoundException(`${model} not found`);
      case 'P2002': // unique constraint failed (e.g. an email that already exists)
        return new ConflictException(
          `${model} with this ${String(error.meta?.target ?? 'value')} already exists`,
        );
      case 'P2003': // foreign key constraint failed (e.g. deleting a product used by an order)
        return new ConflictException(
          `${model} is still referenced by other records`,
        );
      default:
        return null;
    }
  }
}
```

`src/app.module.ts` (replace): registers the filter with `APP_FILTER`:

```ts
import {
  ClassSerializerInterceptor,
  Module,
  ValidationPipe,
} from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';
import { PrismaModule } from './prisma/prisma.module';
import { ProductsModule } from './products/products.module';

// The root module: Nest starts here and loads every imported feature module.
@Module({
  imports: [PrismaModule, ProductsModule],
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
```

`src/products/products.service.ts` (replace): `update` and `remove` are one query each; a missing row becomes 404 through the filter:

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

  // One query each: no "check, then write" race. If the row is missing,
  // Prisma throws P2025 and the global PrismaExceptionFilter returns 404.
  update(id: number, dto: UpdateProductDto) {
    return this.prisma.product.update({ where: { id }, data: dto });
  }

  async remove(id: number): Promise<void> {
    await this.prisma.product.delete({ where: { id } });
  }
}
```

`src/products/products.controller.ts` (replace): `ParseIdPipe` instead of `ParseIntPipe`:

```ts
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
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
import { ParseIdPipe } from '../common/pipes/parse-id.pipe';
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

  // ParseIdPipe turns "5" into 5, and returns 400 for "abc", "0" or ids too big for the column.
  @Get(':id')
  @ApiOkResponse({ type: ProductEntity })
  @ApiBadRequestResponse({ description: 'Invalid id' })
  @ApiNotFoundResponse({ description: 'Product not found' })
  async findOne(@Param('id', ParseIdPipe) id: number): Promise<ProductEntity> {
    return new ProductEntity(await this.productsService.findOne(id));
  }

  @Patch(':id')
  @ApiOkResponse({ type: ProductEntity })
  @ApiBadRequestResponse({ description: 'Invalid id or body' })
  @ApiNotFoundResponse({ description: 'Product not found' })
  async update(
    @Param('id', ParseIdPipe) id: number,
    @Body() dto: UpdateProductDto,
  ): Promise<ProductEntity> {
    return new ProductEntity(await this.productsService.update(id, dto));
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiBadRequestResponse({ description: 'Invalid id' })
  @ApiNotFoundResponse({ description: 'Product not found' })
  remove(@Param('id', ParseIdPipe) id: number): Promise<void> {
    return this.productsService.remove(id);
  }
}
```

### Database constraints

In `prisma/schema.prisma`, change the `name` line to:

```prisma
  name       String   @db.VarChar(200) // same limit as the DTO (@MaxLength(200))
```

Create the migration without applying it, so you can add CHECK rules by hand (`schema.prisma` can't express them):

```bash
npx prisma migrate dev --create-only --name add_products_constraints
```

> If Prisma says the environment is "non-interactive", create the folder yourself: `prisma/migrations/<UTC timestamp>_add_products_constraints/migration.sql`.

`prisma/migrations/20261215181138_add_products_constraints/migration.sql`:

```sql
-- AlterTable: name limited to 200 characters, the same rule as the DTO (@MaxLength(200)).
ALTER TABLE "Product" ALTER COLUMN "name" SET DATA TYPE VARCHAR(200);

-- Added by hand (schema.prisma can't express CHECK constraints).
-- The database itself refuses negative money or stock, even for writes that skip the DTO
-- (scripts, seeds, or a later "stock - quantity" in orders).
ALTER TABLE "Product" ADD CONSTRAINT "Product_priceCents_non_negative" CHECK ("priceCents" >= 0);
ALTER TABLE "Product" ADD CONSTRAINT "Product_stock_non_negative" CHECK ("stock" >= 0);
```

```bash
npx prisma migrate deploy      # apply it (data is kept)
npx prisma migrate status      # "Database schema is up to date!"
```

### Tests

`src/common/pipes/parse-id.pipe.spec.ts` (new):

```ts
import { BadRequestException } from '@nestjs/common';
import { ParseIdPipe } from './parse-id.pipe';

describe('ParseIdPipe', () => {
  const pipe = new ParseIdPipe();

  it.each([
    ['1', 1],
    ['42', 42],
    ['2147483647', 2147483647], // largest INTEGER
  ])('accepts %s', (input, expected) => {
    expect(pipe.transform(input)).toBe(expected);
  });

  it.each(['0', '-1', 'abc', '1.5', '1e3', '', '2147483648', '99999999999'])(
    'rejects "%s" with 400',
    (input) => {
      expect(() => pipe.transform(input)).toThrow(BadRequestException);
    },
  );
});
```

`src/common/filters/prisma-exception.filter.spec.ts` (new):

```ts
import { ArgumentsHost, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaExceptionFilter } from './prisma-exception.filter';

// Unit test: feed the filter a fake Prisma error and a fake HTTP response,
// then check which status code and message it sends.
describe('PrismaExceptionFilter', () => {
  const prismaError = (code: string, meta?: Record<string, unknown>) =>
    new Prisma.PrismaClientKnownRequestError('prisma error', {
      code,
      clientVersion: 'test',
      meta,
    });

  function run(error: Prisma.PrismaClientKnownRequestError) {
    const reply = jest.fn();
    // Fake HTTP adapter: BaseExceptionFilter sends the response through it.
    const httpAdapter = {
      reply,
      isHeadersSent: () => false,
      end: jest.fn(),
    };
    const filter = new PrismaExceptionFilter(httpAdapter as never);
    const host = {
      getArgByIndex: () => ({}),
      switchToHttp: () => ({ getResponse: () => ({}) }),
    } as unknown as ArgumentsHost;

    filter.catch(error, host);
    const [, body, status] = reply.mock.calls[0];
    return { status, body };
  }

  it('P2025 (record not found) → 404', () => {
    const { status, body } = run(
      prismaError('P2025', { modelName: 'Product' }),
    );
    expect(status).toBe(HttpStatus.NOT_FOUND);
    expect(body.message).toBe('Product not found');
  });

  it('P2002 (unique value already used) → 409', () => {
    const { status } = run(
      prismaError('P2002', { modelName: 'User', target: ['email'] }),
    );
    expect(status).toBe(HttpStatus.CONFLICT);
  });

  it('P2003 (foreign key still in use) → 409', () => {
    const { status } = run(prismaError('P2003', { modelName: 'Product' }));
    expect(status).toBe(HttpStatus.CONFLICT);
  });

  it('unknown Prisma codes stay a 500 (no details leaked)', () => {
    const { status, body } = run(prismaError('P1001'));
    expect(status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(body.message).toBe('Internal server error');
  });
});
```

`src/products/products.service.spec.ts` (replace):

```ts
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
```

`test/products.e2e-spec.ts` (replace):

```ts
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';

// Builds the app from AppModule (main.ts is NOT run) + configureApp (URL prefix + versioning),
// so these tests prove global validation and serialization come from AppModule.
describe('Products (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app); // same prefix + versioning as the real app
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects an invalid body with 400 (global ValidationPipe)', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/products')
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

  it('serves routes only under /api/v1 (old and unversioned paths are 404)', async () => {
    const server = app.getHttpServer();
    await request(server).get('/api/v1/products').expect(200);
    await request(server).get('/products').expect(404);
    await request(server).get('/api/products').expect(404);
  });

  it('returns 404 for a missing product', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/products/999999')
      .expect(404);
  });

  it('creates a product with default stock 0 and a computed price (global ClassSerializerInterceptor)', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/products')
      .send({ name: 'Test pen', priceCents: 250 })
      .expect(201);

    expect(created.body).toMatchObject({
      name: 'Test pen',
      priceCents: 250,
      stock: 0,
      price: '2.50',
    });

    const fetched = await request(app.getHttpServer())
      .get(`/api/v1/products/${created.body.id}`)
      .expect(200);

    expect(fetched.body.price).toBe('2.50');
  });
  describe('bad input is a 400, never a 500', () => {
    it.each([
      ['null name', { name: null, priceCents: 100 }],
      ['null stock', { name: 'Pen', priceCents: 100, stock: null }],
      [
        'price too big for the column',
        { name: 'X', priceCents: 3_000_000_000 },
      ],
      [
        'stock too big for the column',
        { name: 'X', priceCents: 1, stock: 1e12 },
      ],
      ['name over 200 characters', { name: 'a'.repeat(201), priceCents: 1 }],
    ])('POST with %s → 400', async (_, body) => {
      await request(app.getHttpServer())
        .post('/api/v1/products')
        .send(body)
        .expect(400);
    });

    it.each(['0', 'abc', '99999999999'])(
      'GET with id "%s" → 400',
      async (id) => {
        await request(app.getHttpServer())
          .get(`/api/v1/products/${id}`)
          .expect(400);
      },
    );

    it('PATCH with {"name": null} → 400', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/products/1')
        .send({ name: null })
        .expect(400);
    });
  });

  describe('update and delete', () => {
    let id: number;

    beforeAll(async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/products')
        .send({ name: 'Mug to change', priceCents: 1000, stock: 3 })
        .expect(201);
      id = res.body.id;
    });

    it('PATCH changes only the sent fields → 200', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/products/${id}`)
        .send({ stock: 12 })
        .expect(200);

      expect(res.body).toMatchObject({
        id,
        name: 'Mug to change',
        priceCents: 1000,
        stock: 12,
        price: '10.00',
      });
    });

    it('PATCH a missing product → 404 (Prisma P2025 via the global filter)', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/products/999999')
        .send({ stock: 1 })
        .expect(404);

      expect(res.body.message).toBe('Product not found');
    });

    it('DELETE → 204, then the product is gone (404)', async () => {
      await request(app.getHttpServer())
        .delete(`/api/v1/products/${id}`)
        .expect(204);
      await request(app.getHttpServer())
        .get(`/api/v1/products/${id}`)
        .expect(404);
    });

    it('DELETE a missing product → 404, not 500', async () => {
      await request(app.getHttpServer())
        .delete(`/api/v1/products/${id}`)
        .expect(404);
    });

    it('two DELETEs at the same time → one 204 and one 404 (no 500)', async () => {
      const created = await request(app.getHttpServer())
        .post('/api/v1/products')
        .send({ name: 'Race mug', priceCents: 500 })
        .expect(201);
      const url = `/api/v1/products/${created.body.id}`;

      const statuses = (
        await Promise.all([
          request(app.getHttpServer()).delete(url),
          request(app.getHttpServer()).delete(url),
        ])
      )
        .map((res) => res.status)
        .sort();

      expect(statuses).toEqual([204, 404]);
    });
  });

  it('the database itself refuses negative stock (CHECK constraint)', async () => {
    const prisma = app.get(PrismaService);
    const product = await prisma.product.create({
      data: { name: 'Check test', priceCents: 100 },
    });

    // Skips the DTO on purpose: goes straight to the database.
    await expect(
      prisma.product.update({
        where: { id: product.id },
        data: { stock: { decrement: 1 } },
      }),
    ).rejects.toThrow(/Product_stock_non_negative/);
  });
});
```

## Step 14. Check everything

```bash
npm run lint                 # no errors
npm test                     # unit tests (no database needed)
npm run test:e2e             # resets coupons_orders_test, then e2e tests (Docker must be running)
npx prisma studio            # optional: browse the data in the browser
```

Expected on 2026-12-15: lint clean, unit tests 22 passed, e2e 19 passed.

## Step 15. Look at the data in DBeaver (optional)

New Database Connection → **PostgreSQL** (standard driver) → Host `localhost`, Port `5432`, Database `coupons_orders`, User `app`, Password `app` → Test Connection → Finish. Table: Databases → coupons_orders → Schemas → public → Tables → **Product** → Data tab. In SQL, quote the name: `SELECT * FROM "Product";`

## Step 1 is done

Next: step 2 (auth: register / login with JWT, admin-only product changes).
