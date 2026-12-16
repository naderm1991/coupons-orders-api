import { validateEnv } from '../../../src/config/env.validation';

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

  it('treats KAFKA_BROKERS as optional but checks its format', () => {
    expect(
      validateEnv({ ...good, KAFKA_BROKERS: 'localhost:9092' }),
    ).toBeTruthy();
    expect(
      validateEnv({ ...good, KAFKA_BROKERS: 'k1:9092,k2:9092' }),
    ).toBeTruthy();
    expect(() => validateEnv({ ...good, KAFKA_BROKERS: 'localhost' })).toThrow(
      /KAFKA_BROKERS/,
    );
    expect(() =>
      validateEnv({ ...good, KAFKA_BROKERS: 'http://localhost:9092' }),
    ).toThrow(/KAFKA_BROKERS/);
  });

  it('refuses a missing DATABASE_URL', () => {
    expect(() => validateEnv({ ...good, DATABASE_URL: '' })).toThrow(
      /DATABASE_URL/,
    );
  });
});
