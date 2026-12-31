const { test } = require('node:test')
const assert = require('node:assert/strict')
const { PGlite } = require('@electric-sql/pglite')
const { migrate } = require('../src/db')
const { hashToken } = require('../src/security')
const {
  runAccountAction,
  validateAccountArguments,
  validateAppOrigin,
} = require('../dist/account.js')

function poolAdapter(pglite, { failTokenInsert = false } = {}) {
  const query = async (sql, params = []) => {
    if (failTokenInsert && sql.startsWith('INSERT INTO account_tokens')) {
      throw new Error('simulated token persistence failure')
    }
    if (sql.startsWith('SELECT pg_advisory_xact_lock')) return { rows: [], rowCount: 1 }
    if (!params.length && (
      sql.includes('CREATE TABLE users (') ||
      sql.startsWith('ALTER TABLE users ADD COLUMN account_state') ||
      sql.startsWith('ALTER TABLE users DROP CONSTRAINT users_role_check') ||
      sql.startsWith('CREATE FUNCTION protect_last_active_administrator')
    )) {
      await pglite.exec(sql)
      return { rows: [], rowCount: 0 }
    }
    const result = await pglite.query(sql, params)
    return {
      rows: result.rows,
      rowCount: result.rows.length || result.affectedRows || 0,
    }
  }

  return {
    query,
    connect: async () => ({ query, release() {} }),
    end: async () => {},
  }
}

async function createDatabase(options) {
  const pglite = new PGlite()
  const pool = poolAdapter(pglite, options)
  await migrate(pool)
  await pglite.query("INSERT INTO users(name,email,role,password_hash) VALUES ('IT Administrator','it@example.test','administrator','password-hash')")
  return { pglite, pool }
}

async function insertUser(pglite, {
  email = 'employee@example.test',
  active = true,
  accountState = active ? 'approved' : 'disabled',
  passwordHash = 'password-hash',
} = {}) {
  const result = await pglite.query(
    'INSERT INTO users(name,email,role,active,account_state,password_hash) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    ['Test Employee', email, 'employee', active, accountState, passwordHash],
  )
  return result.rows[0].id
}

const validArgs = ['disable', ' EMPLOYEE@example.test ']
const env = { APP_ORIGIN: 'https://helpdesk.example.test', ACCOUNT_ACTOR_EMAIL: 'it@example.test', ACCOUNT_ACTION_REASON: 'Verified support request' }

test('account arguments normalize email and reject invalid actions or addresses', () => {
  assert.deepEqual(validateAccountArguments(validArgs), {
    action: 'disable',
    email: 'employee@example.test',
  })

  for (const args of [
    ['delete', 'employee@example.test'],
    ['recover', 'not-an-email'],
    ['enable', ' '],
    ['disable'],
    [],
  ]) {
    assert.throws(() => validateAccountArguments(args), /Usage:/)
  }
})

test('APP_ORIGIN accepts only exact HTTP(S) origins', () => {
  assert.equal(validateAppOrigin('https://helpdesk.example.test'), 'https://helpdesk.example.test')
  assert.equal(validateAppOrigin('http://localhost:5173'), 'http://localhost:5173')

  for (const value of [
    undefined,
    '',
    'ftp://helpdesk.example.test',
    'https://helpdesk.example.test/',
    'https://helpdesk.example.test/app',
    'https://helpdesk.example.test?next=/',
    'https://helpdesk.example.test#fragment',
    'https://user:pass@helpdesk.example.test',
    'not a URL',
  ]) {
    assert.throws(() => validateAppOrigin(value), /APP_ORIGIN/)
  }
})

test('invalid recovery origin is rejected before the database pool is created', async () => {
  let poolCreated = false
  await assert.rejects(
    runAccountAction(['recover', 'employee@example.test'], {
      env: { APP_ORIGIN: 'https://helpdesk.example.test/path' },
      createPoolFn: () => {
        poolCreated = true
        throw new Error('pool should not be created')
      },
    }),
    /APP_ORIGIN/,
  )
  assert.equal(poolCreated, false)
})

test('disable revokes sessions, tokens and recovery requests and records an audit event', async () => {
  const { pglite, pool } = await createDatabase()
  try {
    const userId = await insertUser(pglite)
    await pglite.query(
      'INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval \'1 hour\')',
      [hashToken('session-token'), userId],
    )
    await pglite.query(
      "INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,'invite',now()+interval '1 hour'),($3,$2,'reset',now()+interval '1 hour')",
      [hashToken('invite-token'), userId, hashToken('reset-token')],
    )
    await pglite.query(
      "INSERT INTO recovery_requests(user_id,state) VALUES ($1,'pending'),($1,'issued')",
      [userId],
    )

    const result = await runAccountAction(validArgs, { env, createPoolFn: () => pool })
    assert.deepEqual(result, { action: 'disable', url: null })

    const user = await pglite.query('SELECT active,account_state FROM users WHERE id=$1', [userId])
    assert.deepEqual(user.rows[0], { active: false, account_state: 'disabled' })
    assert.equal((await pglite.query('SELECT token_hash FROM sessions WHERE user_id=$1', [userId])).rows.length, 0)
    assert.equal((await pglite.query('SELECT token_hash FROM account_tokens WHERE user_id=$1', [userId])).rows.length, 0)
    const requests = await pglite.query('SELECT state FROM recovery_requests WHERE user_id=$1 ORDER BY id', [userId])
    assert.deepEqual(requests.rows.map(row => row.state), ['cancelled', 'cancelled'])
    const events = await pglite.query('SELECT action FROM account_activity WHERE user_id=$1', [userId])
    assert.deepEqual(events.rows.map(row => row.action), ['disabled'])
  } finally {
    await pglite.close()
  }
})

test('enable reactivates only a disabled account and revokes stale credentials', async () => {
  const { pglite, pool } = await createDatabase()
  try {
    const userId = await insertUser(pglite, { active: false, accountState: 'disabled' })
    await pglite.query(
      'INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval \'1 hour\')',
      [hashToken('old-session'), userId],
    )
    await pglite.query(
      "INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,'reset',now()+interval '1 hour')",
      [hashToken('old-reset'), userId],
    )

    const result = await runAccountAction(['enable', 'employee@example.test'], {
      env,
      createPoolFn: () => pool,
    })
    assert.deepEqual(result, { action: 'enable', url: null })
    const user = await pglite.query('SELECT active,account_state FROM users WHERE id=$1', [userId])
    assert.deepEqual(user.rows[0], { active: true, account_state: 'approved' })
    assert.equal((await pglite.query('SELECT token_hash FROM sessions WHERE user_id=$1', [userId])).rows.length, 0)
    assert.equal((await pglite.query('SELECT token_hash FROM account_tokens WHERE user_id=$1', [userId])).rows.length, 0)
    const events = await pglite.query('SELECT action FROM account_activity WHERE user_id=$1', [userId])
    assert.deepEqual(events.rows.map(row => row.action), ['enabled'])
  } finally {
    await pglite.close()
  }
})

test('recovery issues a hashed 30-minute token and marks the request issued', async () => {
  const { pglite, pool } = await createDatabase()
  try {
    const userId = await insertUser(pglite)
    await pglite.query(
      "INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,'reset',now()+interval '1 hour')",
      [hashToken('previous-reset-token'), userId],
    )
    await pglite.query(
      "INSERT INTO recovery_requests(user_id,state) VALUES ($1,'pending')",
      [userId],
    )

    const result = await runAccountAction(['recover', 'employee@example.test'], {
      env,
      createPoolFn: () => pool,
      tokenFn: () => 'new-raw-reset-token',
    })

    assert.equal(result.action, 'recover')
    assert.ok(result.url.startsWith('https://helpdesk.example.test/reset-password#token='))
    const rawToken = new URLSearchParams(new URL(result.url).hash.slice(1)).get('token')
    assert.equal(rawToken, 'new-raw-reset-token')

    const tokens = await pglite.query(
      "SELECT token_hash,expires_at > now() AS valid,expires_at <= now()+interval '31 minutes' AS within_window FROM account_tokens WHERE user_id=$1 AND purpose='reset'",
      [userId],
    )
    assert.equal(tokens.rows.length, 1)
    assert.equal(tokens.rows[0].token_hash, hashToken(rawToken))
    assert.notEqual(tokens.rows[0].token_hash, rawToken)
    assert.equal(tokens.rows[0].valid, true)
    assert.equal(tokens.rows[0].within_window, true)

    const requests = await pglite.query('SELECT state FROM recovery_requests WHERE user_id=$1', [userId])
    assert.deepEqual(requests.rows.map(row => row.state), ['issued'])
    const events = await pglite.query('SELECT action FROM account_activity WHERE user_id=$1', [userId])
    assert.deepEqual(events.rows.map(row => row.action), ['recovery_issued'])
  } finally {
    await pglite.close()
  }
})

test('recovery is rejected for disabled or not-yet-activated accounts', async () => {
  const { pglite, pool } = await createDatabase()
  try {
    await insertUser(pglite, { active: false, accountState: 'disabled' })
    await assert.rejects(
      runAccountAction(['recover', 'employee@example.test'], {
        env,
        createPoolFn: () => pool,
      }),
      /Account is disabled or not activated/,
    )
  } finally {
    await pglite.close()
  }

  const second = await createDatabase()
  try {
    await insertUser(second.pglite, { passwordHash: null })
    await assert.rejects(
      runAccountAction(['recover', 'employee@example.test'], {
        env,
        createPoolFn: () => second.pool,
      }),
      /Account is disabled or not activated/,
    )
  } finally {
    await second.pglite.close()
  }
})

test('enable and disable reject account states that do not permit the action', async () => {
  const { pglite, pool } = await createDatabase()
  try {
    await insertUser(pglite)
    await assert.rejects(
      runAccountAction(['enable', 'employee@example.test'], {
        env,
        createPoolFn: () => pool,
      }),
      /Account state does not permit this action/,
    )
    await pglite.query(
      "UPDATE users SET active=false,account_state='disabled' WHERE email='employee@example.test'",
    )
    await assert.rejects(
      runAccountAction(['disable', 'employee@example.test'], {
        env,
        createPoolFn: () => pool,
      }),
      /Account state does not permit this action/,
    )
  } finally {
    await pglite.close()
  }
})

test('recovery token persistence failure rolls back token replacement and request updates', async () => {
  const pglite = new PGlite()
  const pool = poolAdapter(pglite, { failTokenInsert: true })
  await migrate(pool)
  try {
    await pglite.query("INSERT INTO users(name,email,role,password_hash) VALUES ('IT Administrator','it@example.test','administrator','password-hash')")
    const userId = await insertUser(pglite)
    await pglite.query(
      "INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,'reset',now()+interval '1 hour')",
      [hashToken('existing-reset-token'), userId],
    )
    await pglite.query(
      "INSERT INTO recovery_requests(user_id,state) VALUES ($1,'pending')",
      [userId],
    )

    await assert.rejects(
      runAccountAction(['recover', 'employee@example.test'], {
        env,
        createPoolFn: () => pool,
        tokenFn: () => 'new-raw-reset-token',
      }),
      /simulated token persistence failure/,
    )

    const tokens = await pglite.query('SELECT token_hash FROM account_tokens WHERE user_id=$1', [userId])
    assert.deepEqual(tokens.rows.map(row => row.token_hash), [hashToken('existing-reset-token')])
    const requests = await pglite.query('SELECT state FROM recovery_requests WHERE user_id=$1', [userId])
    assert.deepEqual(requests.rows.map(row => row.state), ['pending'])
    const events = await pglite.query('SELECT action FROM account_activity WHERE user_id=$1', [userId])
    assert.equal(events.rows.length, 0)
  } finally {
    await pglite.close()
  }
})

test('unknown accounts are rejected without changing database records', async () => {
  const { pglite, pool } = await createDatabase()
  try {
    await assert.rejects(
      runAccountAction(['disable', 'missing@example.test'], {
        env,
        createPoolFn: () => pool,
      }),
      /Account not found/,
    )
    assert.equal((await pglite.query("SELECT id FROM users WHERE role='employee'")).rows.length, 0)
  } finally {
    await pglite.close()
  }
})
