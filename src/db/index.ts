import crypto from 'node:crypto';
import { Column, getTableColumns, getTableName, is, SQL, Table } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { PgDialect } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function resolveSslOption(
  connectionString?: string,
  hostOverride?: string,
): boolean | { rejectUnauthorized: boolean } | undefined {
  const explicit = process.env['DATABASE_SSL']?.trim().toLowerCase();
  if (['false', 'disable', 'off'].includes(explicit || '')) return false;
  if (['true', 'require', 'verify-ca', 'verify-full'].includes(explicit || '')) {
    return { rejectUnauthorized: true };
  }
  let host = hostOverride?.toLowerCase();
  if (!host && connectionString) {
    try {
      host = new URL(connectionString).hostname.toLowerCase();
    } catch {
      return undefined;
    }
  }
  if (!host) return undefined;
  const isInternal =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.railway.internal') ||
    host.endsWith('.internal');
  return isInternal ? false : { rejectUnauthorized: true };
}

export const createPool = () => {
  if (!global._postgresPool) {
    const connectionString = process.env['DATABASE_URL']?.trim();
    const sqlHost = process.env['SQL_HOST']?.trim();
    const ssl = resolveSslOption(connectionString, sqlHost);

    global._postgresPool = connectionString
      ? new Pool({
          connectionString,
          ssl,
          max: 15,
          connectionTimeoutMillis: 15000,
          idleTimeoutMillis: 30000,
          keepAlive: true,
        })
      : new Pool({
          host: sqlHost,
          port: Number(process.env['SQL_PORT']) || 5432,
          user: process.env['SQL_USER'] || process.env['SQL_ADMIN_USER'],
          password: process.env['SQL_PASSWORD'] || process.env['SQL_ADMIN_PASSWORD'],
          database: process.env['SQL_DB_NAME'],
          ssl,
          max: 10,
          connectionTimeoutMillis: 15000,
          idleTimeoutMillis: 30000,
          keepAlive: true,
        });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle PostgreSQL pool client:', err);
    });
  }
  return global._postgresPool;
};

/**
 * Lightweight in-memory Drizzle mock used when no PostgreSQL connection is
 * configured (e.g. fresh GitHub import in AI Studio without Cloud SQL).
 */
function createInMemoryDatabase() {
  const dialect = new PgDialect();
  const tables = new Map<string, Record<string, unknown>[]>();
  const serialCounters = new Map<string, number>();

  const getRows = (tableName: string) => {
    let rows = tables.get(tableName);
    if (!rows) {
      rows = [];
      tables.set(tableName, rows);
    }
    return rows;
  };

  const buildColLookup = (table: Table) => {
    const cols = getTableColumns(table);
    const sqlToJs = new Map<string, string>();
    for (const [jsKey, col] of Object.entries(cols)) {
      sqlToJs.set(col.name, jsKey);
    }
    return { cols, sqlToJs };
  };

  type JoinedContext = Map<string, { table: Table; row: Record<string, unknown> }>;

  const readField = (ctx: JoinedContext, tableName: string, sqlColName: string): unknown => {
    const entry = ctx.get(tableName);
    if (!entry) return undefined;
    const { sqlToJs } = buildColLookup(entry.table);
    const jsKey = sqlToJs.get(sqlColName) ?? sqlColName;
    return entry.row[jsKey];
  };

  // Recursive descent evaluator for Drizzle-generated PostgreSQL WHERE predicates
  const evalWhere = (expr: SQL | undefined, ctx: JoinedContext): boolean => {
    if (!expr) return true;
    const { sql: rawSql, params } = dialect.sqlToQuery(expr);

    type Tok =
      | { t: 'lp' }
      | { t: 'rp' }
      | { t: 'comma' }
      | { t: 'and' }
      | { t: 'or' }
      | { t: 'not' }
      | { t: 'eq' }
      | { t: 'ne' }
      | { t: 'gt' }
      | { t: 'gte' }
      | { t: 'lt' }
      | { t: 'lte' }
      | { t: 'in' }
      | { t: 'ilike' }
      | { t: 'isnull' }
      | { t: 'isnotnull' }
      | { t: 'col'; table: string; col: string }
      | { t: 'param'; val: unknown }
      | { t: 'lit'; val: unknown };

    const toks: Tok[] = [];
    let i = 0;
    while (i < rawSql.length) {
      if (/\s/.test(rawSql[i])) {
        i++;
        continue;
      }
      if (rawSql[i] === '(') {
        toks.push({ t: 'lp' });
        i++;
        continue;
      }
      if (rawSql[i] === ')') {
        toks.push({ t: 'rp' });
        i++;
        continue;
      }
      if (rawSql[i] === ',') {
        toks.push({ t: 'comma' });
        i++;
        continue;
      }
      if (rawSql.slice(i, i + 2) === '!=' || rawSql.slice(i, i + 2) === '<>') {
        toks.push({ t: 'ne' });
        i += 2;
        continue;
      }
      if (rawSql.slice(i, i + 2) === '>=') {
        toks.push({ t: 'gte' });
        i += 2;
        continue;
      }
      if (rawSql.slice(i, i + 2) === '<=') {
        toks.push({ t: 'lte' });
        i += 2;
        continue;
      }
      if (rawSql[i] === '>') {
        toks.push({ t: 'gt' });
        i++;
        continue;
      }
      if (rawSql[i] === '<') {
        toks.push({ t: 'lt' });
        i++;
        continue;
      }
      if (rawSql[i] === '=') {
        toks.push({ t: 'eq' });
        i++;
        continue;
      }
      if (rawSql[i] === '$') {
        const m = rawSql.slice(i).match(/^\$(\d+)/);
        if (m) {
          toks.push({ t: 'param', val: params[Number(m[1]) - 1] });
          i += m[0].length;
          continue;
        }
      }
      if (rawSql[i] === '"') {
        const m = rawSql.slice(i).match(/^"([^"]+)"\."([^"]+)"/);
        if (m) {
          toks.push({ t: 'col', table: m[1], col: m[2] });
          i += m[0].length;
          continue;
        }
        const mSingle = rawSql.slice(i).match(/^"([^"]+)"/);
        if (mSingle) {
          const firstTable = ctx.keys().next().value || '';
          toks.push({ t: 'col', table: firstTable, col: mSingle[1] });
          i += mSingle[0].length;
          continue;
        }
      }
      if (rawSql[i] === "'") {
        const m = rawSql.slice(i).match(/^'([^']*)'/);
        if (m) {
          toks.push({ t: 'lit', val: m[1] });
          i += m[0].length;
          continue;
        }
      }
      const rest = rawSql.slice(i);
      const mIsNotNull = rest.match(/^is\s+not\s+null\b/i);
      if (mIsNotNull) {
        toks.push({ t: 'isnotnull' });
        i += mIsNotNull[0].length;
        continue;
      }
      const mIsNull = rest.match(/^is\s+null\b/i);
      if (mIsNull) {
        toks.push({ t: 'isnull' });
        i += mIsNull[0].length;
        continue;
      }
      const mWord = rest.match(/^[a-zA-Z0-9_]+/);
      if (mWord) {
        const w = mWord[0].toLowerCase();
        if (w === 'and') toks.push({ t: 'and' });
        else if (w === 'or') toks.push({ t: 'or' });
        else if (w === 'not') toks.push({ t: 'not' });
        else if (w === 'in') toks.push({ t: 'in' });
        else if (w === 'ilike') toks.push({ t: 'ilike' });
        else if (w === 'true') toks.push({ t: 'lit', val: true });
        else if (w === 'false') toks.push({ t: 'lit', val: false });
        else if (!Number.isNaN(Number(w))) toks.push({ t: 'lit', val: Number(w) });
        i += mWord[0].length;
        continue;
      }
      i++;
    }

    let pos = 0;
    const resolveOperand = (tok: Tok | undefined): unknown => {
      if (!tok) return undefined;
      if (tok.t === 'col') return readField(ctx, tok.table, tok.col);
      if (tok.t === 'param' || tok.t === 'lit') return tok.val;
      return undefined;
    };

    const parseOr = (): boolean => {
      let left = parseAnd();
      while (toks[pos]?.t === 'or') {
        pos++;
        const right = parseAnd();
        left = left || right;
      }
      return left;
    };

    const parseAnd = (): boolean => {
      let left = parsePrimary();
      while (toks[pos]?.t === 'and') {
        pos++;
        const right = parsePrimary();
        left = left && right;
      }
      return left;
    };

    const toComparable = (v: unknown): number | string | null => {
      if (v === null || v === undefined) return null;
      if (v instanceof Date) return v.getTime();
      if (typeof v === 'number') return v;
      if (typeof v === 'string') {
        const d = Date.parse(v);
        if (!Number.isNaN(d) && /^\d{4}-\d{2}-\d{2}/.test(v)) return d;
        return v;
      }
      return String(v);
    };

    const parsePrimary = (): boolean => {
      const tok = toks[pos];
      if (!tok) return true;
      if (tok.t === 'not') {
        pos++;
        return !parsePrimary();
      }
      if (tok.t === 'lp') {
        pos++;
        const inner = parseOr();
        if (toks[pos]?.t === 'rp') pos++;
        return inner;
      }
      const leftVal = resolveOperand(toks[pos++]);
      const op = toks[pos];
      if (!op) return Boolean(leftVal);
      if (op.t === 'isnull') {
        pos++;
        return leftVal === null || leftVal === undefined;
      }
      if (op.t === 'isnotnull') {
        pos++;
        return leftVal !== null && leftVal !== undefined;
      }
      if (op.t === 'eq' || op.t === 'ne') {
        pos++;
        const rightVal = resolveOperand(toks[pos++]);
        const equal =
          leftVal instanceof Date && rightVal instanceof Date
            ? leftVal.getTime() === rightVal.getTime()
            : leftVal === rightVal;
        return op.t === 'eq' ? equal : !equal;
      }
      if (op.t === 'gt' || op.t === 'gte' || op.t === 'lt' || op.t === 'lte') {
        pos++;
        const rightVal = resolveOperand(toks[pos++]);
        const a = toComparable(leftVal);
        const b = toComparable(rightVal);
        if (a === null || b === null) return false;
        if (op.t === 'gt') return a > b;
        if (op.t === 'gte') return a >= b;
        if (op.t === 'lt') return a < b;
        return a <= b;
      }
      if (op.t === 'in') {
        pos++;
        const items: unknown[] = [];
        if (toks[pos]?.t === 'lp') {
          pos++;
          while (toks[pos] && toks[pos].t !== 'rp') {
            if (toks[pos].t !== 'comma') {
              items.push(resolveOperand(toks[pos]));
            }
            pos++;
          }
          if (toks[pos]?.t === 'rp') pos++;
        }
        return items.includes(leftVal);
      }
      if (op.t === 'ilike') {
        pos++;
        const pattern = String(resolveOperand(toks[pos++]) ?? '');
        const regexStr = '^' + pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$';
        return new RegExp(regexStr, 'i').test(String(leftVal ?? ''));
      }
      return true;
    };

    return parseOr();
  };

  const applyDefaults = (table: Table, raw: Record<string, unknown>): Record<string, unknown> => {
    const tName = getTableName(table);
    const cols = getTableColumns(table);
    const out: Record<string, unknown> = { ...raw };
    for (const [jsKey, col] of Object.entries(cols)) {
      if (out[jsKey] !== undefined) continue;
      if (col.columnType === 'PgSerial') {
        const next = (serialCounters.get(tName) ?? 0) + 1;
        serialCounters.set(tName, next);
        out[jsKey] = next;
      } else if (col.columnType === 'PgUUID' && col.hasDefault) {
        out[jsKey] = crypto.randomUUID();
      } else if (col.columnType === 'PgTimestamp' && col.hasDefault) {
        out[jsKey] = new Date();
      } else if (col.hasDefault && col.default !== undefined && !is(col.default, SQL)) {
        out[jsKey] = structuredClone(col.default);
      } else {
        out[jsKey] = null;
      }
    }
    return out;
  };

  const makeSelectBuilder = (projection?: Record<string, unknown>) => {
    let baseTable: Table | null = null;
    const joins: { table: Table; on: SQL; left: boolean }[] = [];
    let whereExpr: SQL | undefined;
    let orderExprs: unknown[] = [];
    let groupExprs: unknown[] = [];
    let limitNum: number | undefined;

    const execute = async () => {
      if (!baseTable) return [];
      const baseName = getTableName(baseTable);
      let contexts: JoinedContext[] = getRows(baseName).map((row) => {
        const m: JoinedContext = new Map();
        m.set(baseName, { table: baseTable!, row });
        return m;
      });

      for (const j of joins) {
        const jName = getTableName(j.table);
        const jRows = getRows(jName);
        const nextContexts: JoinedContext[] = [];
        for (const ctx of contexts) {
          let matched = 0;
          for (const jRow of jRows) {
            const combined = new Map(ctx);
            combined.set(jName, { table: j.table, row: jRow });
            if (evalWhere(j.on, combined)) {
              nextContexts.push(combined);
              matched++;
            }
          }
          if (j.left && matched === 0) {
            nextContexts.push(new Map(ctx));
          }
        }
        contexts = nextContexts;
      }

      if (whereExpr) {
        contexts = contexts.filter((ctx) => evalWhere(whereExpr, ctx));
      }

      if (groupExprs.length > 0 && projection) {
        const groups = new Map<string, { ctx: JoinedContext; count: number }>();
        for (const ctx of contexts) {
          const keyParts = groupExprs.map((g) => {
            if (is(g, Column)) {
              return String(readField(ctx, getTableName(g.table), g.name) ?? '');
            }
            return '';
          });
          const gKey = keyParts.join('::');
          const existing = groups.get(gKey);
          if (existing) existing.count += 1;
          else groups.set(gKey, { ctx, count: 1 });
        }
        return Array.from(groups.values()).map(({ ctx, count }) => {
          const item: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(projection)) {
            if (is(v, Column)) {
              item[k] = readField(ctx, getTableName(v.table), v.name);
            } else if (is(v, SQL)) {
              item[k] = count;
            }
          }
          return item;
        });
      }

      if (orderExprs.length > 0) {
        const specs = orderExprs.map((o) => {
          if (is(o, Column)) {
            return { table: getTableName(o.table), col: o.name, desc: false };
          }
          if (is(o, SQL)) {
            const q = dialect.sqlToQuery(o).sql;
            const m = q.match(/"([^"]+)"\."([^"]+)"(?:\s+(desc|asc))?/i);
            if (m) {
              return { table: m[1], col: m[2], desc: (m[3] || '').toLowerCase() === 'desc' };
            }
          }
          return null;
        });
        contexts.sort((a, b) => {
          for (const s of specs) {
            if (!s) continue;
            const va = readField(a, s.table, s.col);
            const vb = readField(b, s.table, s.col);
            const na = va instanceof Date ? va.getTime() : va;
            const nb = vb instanceof Date ? vb.getTime() : vb;
            if (na === nb) continue;
            if (na == null) return s.desc ? 1 : -1;
            if (nb == null) return s.desc ? -1 : 1;
            const cmp = na < nb ? -1 : 1;
            return s.desc ? -cmp : cmp;
          }
          return 0;
        });
      }

      if (typeof limitNum === 'number') {
        contexts = contexts.slice(0, limitNum);
      }

      return contexts.map((ctx) => {
        if (!projection) {
          return { ...(ctx.get(baseName)?.row ?? {}) };
        }
        const item: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(projection)) {
          if (is(v, Table)) {
            const tRow = ctx.get(getTableName(v))?.row;
            item[k] = tRow ? { ...tRow } : null;
          } else if (is(v, Column)) {
            item[k] = readField(ctx, getTableName(v.table), v.name);
          } else if (is(v, SQL)) {
            item[k] = 0;
          }
        }
        return item;
      });
    };

    const builder: Record<string, unknown> = {
      from(t: Table) {
        baseTable = t;
        return builder;
      },
      innerJoin(t: Table, on: SQL) {
        joins.push({ table: t, on, left: false });
        return builder;
      },
      leftJoin(t: Table, on: SQL) {
        joins.push({ table: t, on, left: true });
        return builder;
      },
      where(expr: SQL) {
        whereExpr = expr;
        return builder;
      },
      groupBy(...exprs: unknown[]) {
        groupExprs = exprs;
        return builder;
      },
      orderBy(...exprs: unknown[]) {
        orderExprs = exprs;
        return builder;
      },
      limit(n: number) {
        limitNum = n;
        return builder;
      },
      then(onFulfilled: (val: unknown[]) => unknown, onRejected?: (err: unknown) => unknown) {
        return execute().then(onFulfilled, onRejected);
      },
    };
    return builder;
  };

  const makeInsertBuilder = (table: Table) => {
    let items: Record<string, unknown>[] = [];
    let ignoreConflict = false;
    let conflictTarget: Column | null = null;
    let conflictSet: Record<string, unknown> | null = null;
    let wantReturn = false;

    const execute = async () => {
      const tName = getTableName(table);
      const rows = getRows(tName);
      const inserted: Record<string, unknown>[] = [];
      for (const raw of items) {
        if (conflictTarget && conflictSet) {
          const { sqlToJs } = buildColLookup(table);
          const targetKey = sqlToJs.get(conflictTarget.name) ?? conflictTarget.name;
          const existing = rows.find((r) => r[targetKey] === raw[targetKey]);
          if (existing) {
            Object.assign(existing, conflictSet);
            inserted.push({ ...existing });
            continue;
          }
        } else if (ignoreConflict) {
          const cols = getTableColumns(table);
          const uniqueKeys = Object.entries(cols)
            .filter(([, c]) => c.isUnique)
            .map(([k]) => k);
          const dup = uniqueKeys.some((uk) => raw[uk] !== undefined && rows.some((r) => r[uk] === raw[uk]));
          if (dup) continue;
        }
        const row = applyDefaults(table, raw);
        rows.push(row);
        inserted.push({ ...row });
      }
      return wantReturn ? inserted : [];
    };

    const builder: Record<string, unknown> = {
      values(val: Record<string, unknown> | Record<string, unknown>[]) {
        items = Array.isArray(val) ? val : [val];
        return builder;
      },
      onConflictDoNothing() {
        ignoreConflict = true;
        return builder;
      },
      onConflictDoUpdate(cfg: { target: Column; set: Record<string, unknown> }) {
        conflictTarget = cfg.target;
        conflictSet = cfg.set;
        return builder;
      },
      returning() {
        wantReturn = true;
        return builder;
      },
      then(onFulfilled: (val: unknown[]) => unknown, onRejected?: (err: unknown) => unknown) {
        return execute().then(onFulfilled, onRejected);
      },
    };
    return builder;
  };

  const makeUpdateBuilder = (table: Table) => {
    let patch: Record<string, unknown> = {};
    let whereExpr: SQL | undefined;
    let wantReturn = false;

    const execute = async () => {
      const tName = getTableName(table);
      const rows = getRows(tName);
      const updated: Record<string, unknown>[] = [];
      for (const row of rows) {
        const ctx: JoinedContext = new Map([[tName, { table, row }]]);
        if (!evalWhere(whereExpr, ctx)) continue;
        for (const [k, v] of Object.entries(patch)) {
          if (v === undefined) continue;
          if (is(v, SQL)) {
            const { sql: q, params } = dialect.sqlToQuery(v);
            const cur = Number(row[k] ?? 0);
            if (/greatest/i.test(q)) {
              const delta = Number(params[0] ?? 1);
              row[k] = Math.max(0, cur - delta);
            } else if (q.includes('+')) {
              const delta = params.length > 0 ? Number(params[0]) : 1;
              row[k] = cur + delta;
            }
          } else {
            row[k] = v;
          }
        }
        updated.push({ ...row });
      }
      return wantReturn ? updated : [];
    };

    const builder: Record<string, unknown> = {
      set(val: Record<string, unknown>) {
        patch = val;
        return builder;
      },
      where(expr: SQL) {
        whereExpr = expr;
        return builder;
      },
      returning() {
        wantReturn = true;
        return builder;
      },
      then(onFulfilled: (val: unknown[]) => unknown, onRejected?: (err: unknown) => unknown) {
        return execute().then(onFulfilled, onRejected);
      },
    };
    return builder;
  };

  const makeDeleteBuilder = (table: Table) => {
    let whereExpr: SQL | undefined;
    let wantReturn = false;

    const execute = async () => {
      const tName = getTableName(table);
      const rows = getRows(tName);
      const removed: Record<string, unknown>[] = [];
      const kept: Record<string, unknown>[] = [];
      for (const row of rows) {
        const ctx: JoinedContext = new Map([[tName, { table, row }]]);
        if (evalWhere(whereExpr, ctx)) removed.push({ ...row });
        else kept.push(row);
      }
      tables.set(tName, kept);
      return wantReturn ? removed : [];
    };

    const builder: Record<string, unknown> = {
      where(expr: SQL) {
        whereExpr = expr;
        return builder;
      },
      returning() {
        wantReturn = true;
        return builder;
      },
      then(onFulfilled: (val: unknown[]) => unknown, onRejected?: (err: unknown) => unknown) {
        return execute().then(onFulfilled, onRejected);
      },
    };
    return builder;
  };

  const inMemDb = {
    select: (projection?: Record<string, unknown>) => makeSelectBuilder(projection),
    insert: (table: Table) => makeInsertBuilder(table),
    update: (table: Table) => makeUpdateBuilder(table),
    delete: (table: Table) => makeDeleteBuilder(table),
    execute: async () => ({ rows: [] }),
    transaction: async <T>(fn: (tx: NodePgDatabase<typeof schema>) => Promise<T>): Promise<T> =>
      fn(inMemDb as unknown as NodePgDatabase<typeof schema>),
    query: new Proxy({}, { get: () => ({ findMany: async () => [], findFirst: async () => null }) }),
  };

  return inMemDb as unknown as NodePgDatabase<typeof schema>;
}

const databaseUrl = process.env['DATABASE_URL']?.trim();
const sqlHost = process.env['SQL_HOST']?.trim();
const sqlDatabase = process.env['SQL_DB_NAME']?.trim();
const sqlUser = (process.env['SQL_USER'] || process.env['SQL_ADMIN_USER'] || '').trim();
const sqlPassword = process.env['SQL_PASSWORD'] || process.env['SQL_ADMIN_PASSWORD'] || '';
const hasDbConfig = Boolean(databaseUrl || (sqlHost && sqlDatabase && sqlUser && sqlPassword));
const isProduction = process.env['NODE_ENV'] === 'production';

if (!databaseUrl && sqlHost && !(sqlDatabase && sqlUser && sqlPassword)) {
  throw new Error('Incomplete SQL_* configuration. Set SQL_HOST, SQL_DB_NAME, SQL_USER and SQL_PASSWORD, or use DATABASE_URL.');
}
if (!hasDbConfig && isProduction) {
  throw new Error('PostgreSQL is required in production. Set DATABASE_URL to the Railway Postgres reference variable.');
}

let db: NodePgDatabase<typeof schema>;
let dbPool: Pool;

if (hasDbConfig) {
  // Pool construction is lazy; assertDatabaseReady() performs the actual connection
  // check before the HTTP server starts accepting traffic.
  const pool = createPool();
  db = drizzle(pool, { schema });
  dbPool = pool;
} else {
  console.warn('[VornRoom] PostgreSQL is not configured; using the development-only in-memory mock.');
  db = createInMemoryDatabase();
  dbPool = {
    query: async () => ({ rows: [{ '?column?': 1 }] }),
    connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }),
    on: () => {},
  } as unknown as Pool;
}

/** Fail fast instead of serving a production app backed by an unreachable database. */
export async function assertDatabaseReady(): Promise<void> {
  if (!hasDbConfig) {
    if (isProduction) throw new Error('PostgreSQL is not configured. Set DATABASE_URL in Railway.');
    return;
  }

  try {
    await dbPool.query('SELECT 1');
    await dbPool.query('ALTER TABLE sessions ADD COLUMN IF NOT EXISTS active_document_view jsonb');
  } catch (error) {
    console.error('[VornRoom] PostgreSQL connection check failed:', error);
    throw new Error('PostgreSQL is unavailable. Check DATABASE_URL, credentials, networking, and DATABASE_SSL.');
  }
}

export const isPostgresConfigured = hasDbConfig;
export { db, dbPool };
