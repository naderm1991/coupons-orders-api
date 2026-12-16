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

  if (errors.length) {
    throw new Error(`Invalid environment:\n- ${errors.join('\n- ')}`);
  }
  return env;
}
