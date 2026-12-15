import { INestApplication } from '@nestjs/common';

// App-level settings that can't live in a module (Nest only sets them on the app).
// Called by main.ts AND by the e2e tests, so tests use the same URLs as the real app.
export function configureApp(app: INestApplication): void {
  // Every route starts with /api/v1 (e.g. /api/v1/products).
  // A future breaking change can ship as /api/v2 without breaking v1 clients.
  app.setGlobalPrefix('api/v1');
}
