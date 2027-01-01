const { createHmac } = require('node:crypto')

const CLEANUP_INTERVAL_MS = 15 * 60 * 1000
/** @type {WeakMap<object, { lastCleanupAt: number, inFlight: Promise<unknown> | undefined }>} */
const cleanupStates = new WeakMap()

/**
 * Run at most one expiry cleanup at a time for each shared database pool.
 * Concurrent first requests wait for the same cleanup rather than stampeding PostgreSQL.
 * @param {import('./db').DatabasePool} pool
 * @returns {Promise<void>}
 */
async function cleanupExpiredCounters(pool) {
  let state = cleanupStates.get(pool)
  if (!state) {
    state = { lastCleanupAt: 0, inFlight: undefined }
    cleanupStates.set(pool, state)
  }
  if (Date.now() - state.lastCleanupAt < CLEANUP_INTERVAL_MS) return
  if (!state.inFlight) {
    state.inFlight = pool.query('DELETE FROM rate_limit_counters WHERE reset_at <= now()')
      .then(() => { state.lastCleanupAt = Date.now() })
      .finally(() => { state.inFlight = undefined })
  }
  await state.inFlight
}

/**
 * PostgreSQL-backed express-rate-limit store.
 * Counter keys are HMAC digests; raw IP, email, token and account keys are never persisted.
 */
class PostgresRateLimitStore {
  /**
   * @param {import('./db').DatabasePool} pool
   * @param {string} secret
   * @param {string} namespace
   */
  constructor(pool, secret, namespace) {
    if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) {
      throw new Error('RATE_LIMIT_HMAC_SECRET must contain at least 32 bytes.')
    }
    if (typeof namespace !== 'string' || !/^[a-z0-9:_-]{1,100}$/.test(namespace)) {
      throw new Error('Rate-limit namespace is invalid.')
    }
    this.pool = pool
    this.secret = secret
    this.namespace = namespace
    /** @type {number | undefined} */
    this.windowMs
  }

  /**
   * @param {string} key
   * @returns {string}
   */
  digest(key) {
    return createHmac('sha256', this.secret)
      .update(this.namespace + '\0' + key, 'utf8')
      .digest('hex')
  }

  /** @param {{ windowMs: number }} options */
  init(options) {
    if (!Number.isSafeInteger(options.windowMs) || options.windowMs < 1) {
      throw new Error('Rate-limit window must be a positive integer.')
    }
    this.windowMs = options.windowMs
  }

  /**
   * Atomically increment a shared counter using PostgreSQL's clock.
   * @param {string} key
   * @returns {Promise<{ totalHits: number, resetTime: Date }>}
   */
  async increment(key) {
    if (!this.windowMs) throw new Error('Rate-limit store has not been initialized.')
    await cleanupExpiredCounters(this.pool)
    const result = await this.pool.query(
      "INSERT INTO rate_limit_counters (bucket_key, hits, reset_at) VALUES ($1, 1, now() + ($2 * interval '1 millisecond')) " +
      'ON CONFLICT (bucket_key) DO UPDATE SET ' +
      'hits = CASE WHEN rate_limit_counters.reset_at <= now() THEN 1 ELSE rate_limit_counters.hits + 1 END, ' +
      "reset_at = CASE WHEN rate_limit_counters.reset_at <= now() THEN now() + ($2 * interval '1 millisecond') ELSE rate_limit_counters.reset_at END " +
      'RETURNING hits, reset_at',
      [this.digest(key), this.windowMs],
    )
    const row = result.rows[0]
    if (!row) throw new Error('Rate-limit counter update returned no row.')
    return { totalHits: Number(row.hits), resetTime: new Date(/** @type {string | number | Date} */ (row.reset_at)) }
  }

  /** @param {string} key */
  async decrement(key) {
    await this.pool.query(
      'UPDATE rate_limit_counters SET hits = GREATEST(hits - 1, 0) WHERE bucket_key = $1',
      [this.digest(key)],
    )
  }

  /** @param {string} key */
  async resetKey(key) {
    await this.pool.query('DELETE FROM rate_limit_counters WHERE bucket_key = $1', [this.digest(key)])
  }

  shutdown() {}
}

module.exports = { PostgresRateLimitStore }
