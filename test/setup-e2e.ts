// Runs before the e2e tests (see jest-e2e.json "setupFiles").
// Safety net: never run e2e tests against a database that isn't a test database.
const url = process.env.DATABASE_URL ?? '';

if (!url.includes('_test')) {
  throw new Error(
    `Refusing to run e2e tests: DATABASE_URL is not a test database (${url.replace(/\/\/.*@/, '//***@')}). ` +
      'Run them with "npm run test:e2e", which loads .env.test.',
  );
}
