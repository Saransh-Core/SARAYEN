import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.string().url().refine((value) => value.startsWith('postgres://') || value.startsWith('postgresql://')),
  APP_ORIGIN: z.string().url().optional(),
});

export function getLocalDatabaseEnv() {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  return envSchema.parse({ DATABASE_URL: url, APP_ORIGIN: process.env.APP_ORIGIN });
}

