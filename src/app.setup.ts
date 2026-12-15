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
