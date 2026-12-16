import { validateEnv } from './env.validation';

describe('validateEnv', () => {
  const good = { DATABASE_URL: 'postgresql://x', JWT_SECRET: 'a'.repeat(32) };

  it('accepts a complete environment', () => {
    expect(validateEnv(good)).toEqual(good);
  });

  it('refuses a missing or short JWT_SECRET', () => {
    expect(() => validateEnv({ ...good, JWT_SECRET: undefined })).toThrow(
      /JWT_SECRET/,
    );
    expect(() => validateEnv({ ...good, JWT_SECRET: 'short' })).toThrow(
      /JWT_SECRET/,
    );
  });

  it('refuses a missing DATABASE_URL', () => {
    expect(() => validateEnv({ ...good, DATABASE_URL: '' })).toThrow(
      /DATABASE_URL/,
    );
  });
});
