// Runs before the e2e tests (see jest-e2e.json "setupFiles").
// Second safety net: the first one runs before the database reset (npm run db:test:guard).
import { assertTestDatabase } from './assert-test-db';

assertTestDatabase(process.env.DATABASE_URL);
