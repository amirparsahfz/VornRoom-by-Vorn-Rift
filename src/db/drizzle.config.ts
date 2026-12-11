import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = process.env['DATABASE_URL']?.trim();

function resolveSsl(host?: string): boolean | { rejectUnauthorized: boolean } | undefined {
  const explicit = process.env['DATABASE_SSL']?.toLowerCase();
  if (['false', 'disable', 'off'].includes(explicit || '')) return false;
  if (['true', 'require', 'verify-ca', 'verify-full'].includes(explicit || '')) {
    return { rejectUnauthorized: true };
  }
  if (['allow', 'no-verify', 'insecure'].includes(explicit || '')) {
    return { rejectUnauthorized: false };
  }

  const normalizedHost = host?.toLowerCase();
  if (!normalizedHost) return undefined;
  if (
    normalizedHost === 'localhost' ||
    normalizedHost === '127.0.0.1' ||
    normalizedHost.endsWith('.railway.internal') ||
    normalizedHost.endsWith('.internal')
  ) return false;
  return { rejectUnauthorized: true };
}

function buildDbCredentials() {
  if (databaseUrl) {
    let parsed: URL;
    try {
      parsed = new URL(databaseUrl);
    } catch {
      throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.');
    }

    // Use Drizzle Kit's structured PostgreSQL credentials so the same
    // host-based SSL policy is applied to schema pushes as to the app pool.
    return {
      host: parsed.hostname,
      port: Number(parsed.port) || 5432,
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: decodeURIComponent(parsed.pathname.replace(/^\//, '')),
      ssl: resolveSsl(parsed.hostname),
    };
  }

  const sqlHost = process.env['SQL_HOST'];
  const sqlDbName = process.env['SQL_DB_NAME'];
  const user = process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'];
  const password = process.env['SQL_ADMIN_PASSWORD'] || process.env['SQL_PASSWORD'];

  if (!sqlHost) throw new Error('DATABASE_URL or SQL_HOST must be set in environment variables.');
  if (!sqlDbName) throw new Error('DATABASE_URL or SQL_DB_NAME must be set in environment variables.');
  if (!user) throw new Error('DATABASE_URL or SQL_ADMIN_USER must be set in environment variables.');
  if (!password) throw new Error('DATABASE_URL or SQL_ADMIN_PASSWORD must be set in environment variables.');

  return {
    host: sqlHost,
    user,
    password,
    database: sqlDbName,
    port: Number(process.env['SQL_PORT']) || 5432,
    ssl: resolveSsl(sqlHost),
  };
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: buildDbCredentials(),
  verbose: true,
});
