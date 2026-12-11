import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = process.env['DATABASE_URL']?.trim();

function resolveSsl(host?: string): boolean {
  const explicit = process.env['DATABASE_SSL']?.trim().toLowerCase();
  if (['false', 'disable', 'off'].includes(explicit || '')) return false;
  if (['true', 'require', 'verify-ca', 'verify-full'].includes(explicit || '')) return true;
  const normalizedHost = host?.toLowerCase() || '';
  return !(
    normalizedHost === 'localhost' ||
    normalizedHost === '127.0.0.1' ||
    normalizedHost.endsWith('.railway.internal') ||
    normalizedHost.endsWith('.internal')
  );
}

function buildDbCredentials() {
  if (databaseUrl) {
    const host = (() => {
      try { return new URL(databaseUrl).hostname; } catch { return ''; }
    })();
    return {
      url: databaseUrl,
      ssl: resolveSsl(host),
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
