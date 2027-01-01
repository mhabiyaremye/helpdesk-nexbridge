const { test } = require('node:test')
const assert = require('node:assert/strict')
const { PGlite } = require('@electric-sql/pglite')
const { Pool } = require('pg')
const { randomUUID } = require('node:crypto')
const { PostgresRateLimitStore } = require('../src/rate-limit-store')
const { migrate } = require('../src/db')

async function pglitePool() {
  const database = new PGlite()
  const query = async (sql, params = []) => {
    if (sql.startsWith('SELECT pg_advisory_xact_lock')) return { rows: [], rowCount: 1 }
    if (params.length) {
      const result = await database.query(sql, params)
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length }
    }
    const results = await database.exec(sql)
    const result = results.at(-1)
    return { rows: result?.rows || [], rowCount: result?.affectedRows ?? 0 }
  }
  return { database, pool: { query, connect: async () => ({ query, release() {} }) } }
}

test('independent store instances share atomic counters without storing raw keys', async () => {
  const { database, pool } = await pglitePool()
  const secret = 'test-only-rate-limit-secret-with-at-least-32-bytes'
  const first = new PostgresRateLimitStore(pool, secret, 'auth:login')
  const second = new PostgresRateLimitStore(pool, secret, 'auth:login')
  first.init({ windowMs: 60_000 })
  second.init({ windowMs: 60_000 })
  try {
    await migrate(pool)
    const results = []
    for (let index = 0; index < 8; index++) {
      results.push(await (index % 2 ? first : second).increment('identity:private@example.test:ip:192.0.2.10'))
    }
    assert.equal(Math.max(...results.map(result => result.totalHits)), 8)
    const stored = (await database.query('SELECT bucket_key, hits FROM rate_limit_counters')).rows
    assert.equal(stored.length, 1)
    assert.equal(stored[0].hits, 8)
    assert.doesNotMatch(stored[0].bucket_key, /private|192\.0\.2\.10|identity/)
  } finally {
    await database.close()
  }
})

test('rate-limit namespaces are isolated and expired counters reset atomically', async () => {
  const { database, pool } = await pglitePool()
  const secret = 'test-only-rate-limit-secret-with-at-least-32-bytes'
  const login = new PostgresRateLimitStore(pool, secret, 'auth:login')
  const recovery = new PostgresRateLimitStore(pool, secret, 'auth:recovery')
  login.init({ windowMs: 60_000 })
  recovery.init({ windowMs: 60_000 })
  try {
    await migrate(pool)
    assert.equal((await login.increment('same-key')).totalHits, 1)
    assert.equal((await recovery.increment('same-key')).totalHits, 1)
    const digest = login.digest('same-key')
    await pool.query("UPDATE rate_limit_counters SET reset_at = now() - interval '1 second' WHERE bucket_key = $1", [digest])
    const restarted = new PostgresRateLimitStore(pool, secret, 'auth:login')
    restarted.init({ windowMs: 60_000 })
    const next = await restarted.increment('same-key')
    assert.equal(next.totalHits, 1)
    const rows = (await database.query('SELECT hits FROM rate_limit_counters WHERE bucket_key = $1', [digest])).rows
    assert.equal(rows[0].hits, 1)
  } finally {
    await database.close()
  }
})

test('rate-limit store rejects weak secrets and fails closed on database errors', async () => {
  assert.throws(() => new PostgresRateLimitStore({ query: async () => ({ rows: [] }) }, 'short', 'auth:login'), /at least 32 bytes/)
  const store = new PostgresRateLimitStore({
    query: async () => { throw new Error('database unavailable') },
  }, 'test-only-rate-limit-secret-with-at-least-32-bytes', 'auth:login')
  store.init({ windowMs: 60_000 })
  await assert.rejects(store.increment('client-key'), /database unavailable/)
})

test('parallel PostgreSQL requests share one counter across independent stores', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL })
  const namespace = 'test:' + randomUUID().replaceAll('-', '')
  const key = 'client:' + randomUUID()
  const secret = 'test-only-rate-limit-secret-with-at-least-32-bytes'
  const first = new PostgresRateLimitStore(pool, secret, namespace)
  const second = new PostgresRateLimitStore(pool, secret, namespace)
  first.init({ windowMs: 60_000 })
  second.init({ windowMs: 60_000 })
  try {
    await migrate(pool)
    const results = await Promise.all(Array.from({ length: 32 }, (_, index) =>
      (index % 2 ? first : second).increment(key)
    ))
    assert.equal(Math.max(...results.map(result => result.totalHits)), 32)
    const stored = await pool.query('SELECT hits FROM rate_limit_counters WHERE bucket_key = $1', [first.digest(key)])
    assert.equal(stored.rows[0].hits, 32)
  } finally {
    await first.resetKey(key).catch(() => {})
    await pool.end()
  }
})

test('concurrent first requests share one expired-counter cleanup per database pool', async () => {
  let deleteCalls = 0
  let hits = 0
  /** @type {() => void} */
  let releaseDelete
  /** @type {() => void} */
  let signalDeleteStarted
  const deleteGate = new Promise(resolve => { releaseDelete = resolve })
  const deleteStarted = new Promise(resolve => { signalDeleteStarted = resolve })
  const pool = {
    query: async sql => {
      if (sql.startsWith('DELETE FROM rate_limit_counters')) {
        deleteCalls++
        signalDeleteStarted()
        await deleteGate
        return { rows: [], rowCount: 0 }
      }
      if (sql.startsWith('INSERT INTO rate_limit_counters')) {
        hits++
        return { rows: [{ hits, reset_at: new Date() }], rowCount: 1 }
      }
      throw new Error('Unexpected query in cleanup concurrency test.')
    },
  }
  const secret = 'test-only-rate-limit-secret-with-at-least-32-bytes'
  const first = new PostgresRateLimitStore(pool, secret, 'auth:login')
  const second = new PostgresRateLimitStore(pool, secret, 'auth:recovery')
  first.init({ windowMs: 60_000 })
  second.init({ windowMs: 60_000 })
  const requests = [first.increment('first-client'), second.increment('second-client')]
  await deleteStarted
  releaseDelete()
  const results = await Promise.all(requests)
  assert.equal(deleteCalls, 1)
  assert.equal(hits, 2)
  assert.deepEqual(results.map(result => result.totalHits), [1, 2])
})
