// Checks the environment once at startup: the app refuses to start with a missing
// or weak setting, instead of failing later on the first request that needs it.
// Used by ConfigModule.forRoot({ validate }) in app.module.ts.
export function validateEnv(env: Record<string, unknown>) {
  const errors: string[] = [];

  if (!env.DATABASE_URL) errors.push('DATABASE_URL is required');

  const secret = String(env.JWT_SECRET ?? '');
  if (secret.length < 32) {
    errors.push(
      'JWT_SECRET must be at least 32 characters (try: openssl rand -base64 48)',
    );
  }

  // Optional. Unset = Kafka off (events are skipped). Set = "host:port" or a comma list.
  const brokers = env.KAFKA_BROKERS;
  if (
    brokers !== undefined &&
    brokers !== '' &&
    !/^[^\s,:]+:\d+(,[^\s,:]+:\d+)*$/.test(String(brokers))
  ) {
    errors.push(
      'KAFKA_BROKERS must look like "localhost:9092" or "host1:9092,host2:9092"',
    );
  }

  const rateLimit = env.AUTH_RATE_LIMIT;
  if (
    rateLimit !== undefined &&
    !(Number.isInteger(Number(rateLimit)) && Number(rateLimit) > 0)
  ) {
    errors.push(
      'AUTH_RATE_LIMIT must be a positive whole number (requests per minute)',
    );
  }

  if (errors.length) {
    throw new Error(`Invalid environment:\n- ${errors.join('\n- ')}`);
  }
  return env;
}
