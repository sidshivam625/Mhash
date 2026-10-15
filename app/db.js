import pg from 'pg';
import { HttpError } from './validation.js';

// The login name in a connection URL. Not `new URL()`: Cloud SQL's socket form (postgresql://user:pw@/db?host=/cloudsql/...) has
// no host, which URL() rejects although pg accepts it.
export const loginOf = url => decodeURIComponent(/^postgres(?:ql)?:\/\/([^:@/]*)/i.exec(url)?.[1] ?? '');

export function database(env = process.env) {
  const pools = {};
  for (const [kind, key] of Object.entries({read:'APP_READ_DATABASE_URL', ingest:'APP_INGEST_DATABASE_URL', review:'APP_REVIEW_DATABASE_URL'})) {
    if (!env[key]) throw new Error(`Missing ${key}. Run npm run setup:local or configure service credentials.`);
    if (['ft_owner','postgres'].includes(loginOf(env[key]))) throw new Error('Application connections cannot use a database owner.');
    pools[kind] = new pg.Pool({ connectionString:env[key], max:5, connectionTimeoutMillis:5000, statement_timeout:10000 });
  }
  return {
    // 'public' is the public-facing API role (cards, usage log). It shares the ft_api connection with 'review'.
    async transaction(kind, action) {
      const client = await pools[kind === 'public' ? 'review' : kind].connect();
      try {
        await client.query('BEGIN');
        await client.query("SET LOCAL statement_timeout = '10s'");
        const identity = await client.query('SELECT r.rolsuper, current_user = pg_get_userbyid(d.datdba) AS owns_db FROM pg_roles r CROSS JOIN pg_database d WHERE r.rolname=current_user AND d.datname=current_database()');
        if (identity.rows[0].rolsuper || identity.rows[0].owns_db) throw new Error('Refusing privileged application connection.');
        const result = await action(client);
        await client.query('COMMIT'); return result;
      } catch (error) { await client.query('ROLLBACK'); throw error; }
      finally { client.release(); }
    },
    async now() { return (await pools.read.query('SELECT ops.server_now() AS now')).rows[0].now; },
    async close() { await Promise.all(Object.values(pools).map(p => p.end())); }
  };
}
export async function one(client, sql, params = []) { return (await client.query(sql, params)).rows[0]; }
export function dbError(error) {
  if (error instanceof HttpError) return error;
  if (['23514','22023','23503','23502','22P02'].includes(error.code)) return new HttpError(400,'The observation violates a data constraint. Check its value, unit and timestamps.');
  if (error.code === '23505') return new HttpError(409,'This identifier is already in use.');
  return new HttpError(503,'The operation could not complete. Your request can be retried.');
}
