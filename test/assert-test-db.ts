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
