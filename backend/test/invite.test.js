const { test } = require('node:test')
const assert = require('node:assert/strict')
const { PGlite } = require('@electric-sql/pglite')
const { migrate } = require('../src/db')
const { hashToken } = require('../src/security')
const { runInvitation, validateAppOrigin, validateInviteArguments } = require('../dist/invite.js')

function poolAdapter(pglite, { failTokenInsert = false } = {}) {
  const query = async (sql, params = []) => {
    if (failTokenInsert && sql.startsWith('INSERT INTO account_tokens')) {
      throw new Error('simulated token persistence failure')
    }
    if (sql.startsWith('SELECT pg_advisory_xact_lock')) return { rows: [], rowCount: 1 }
    if (!params.length && (sql.includes('CREATE TABLE users (') || sql.startsWith('ALTER TABLE users ADD COLUMN account_state') || sql.startsWith('ALTER TABLE users DROP CONSTRAINT users_role_check') || sql.startsWith('CREATE FUNCTION protect_last_active_administrator'))) {
      await pglite.exec(sql)
      return { rows: [], rowCount: 0 }
    }
    const result = await pglite.query(sql, params)
    return { rows: result.rows, rowCount: result.rows.length || result.affectedRows || 0 }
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

const validArgs = ['employee', '  NEW.USER@example.test ', ' New Employee ']
const env = { APP_ORIGIN: 'https://helpdesk.example.test', INVITE_ACTOR_EMAIL: 'it@example.test', INVITE_ACTION_REASON: 'Approved onboarding request' }

test('invitation arguments normalize email and reject invalid roles, email and names', () => {
  assert.deepEqual(validateInviteArguments(validArgs), {
    role: 'employee',
    email: 'new.user@example.test',
    name: 'New Employee',
  })

  for (const args of [
    ['administrator', 'new@example.test', 'New Employee'],
    ['employee', 'not-an-email', 'New Employee'],
    ['employee', 'new@example.test', ' '],
    ['employee', 'new@example.test', 'x'.repeat(101)],
    ['employee', undefined, 'New Employee'],
  ]) {
    assert.throws(() => validateInviteArguments(args), /Usage:/)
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

test('invalid origin is rejected before the database pool is created', async () => {
  let poolCreated = false
  await assert.rejects(
    runInvitation(validArgs, {
      env: { APP_ORIGIN: 'https://helpdesk.example.test/path' },
      createPoolFn: () => { poolCreated = true; throw new Error('should not create pool') },
    }),
    /APP_ORIGIN/,
  )
  assert.equal(poolCreated, false)
})

test('successful invitation stores only a token hash and sends a 24-hour activation link', async () => {
  const { pglite, pool } = await createDatabase()
  const sent = []
  try {
    const result = await runInvitation(validArgs, {
      env,
      createPoolFn: () => pool,
      createMailerFn: () => async (...args) => { sent.push(args) },
    })

    assert.equal(result.delivery, 'sent')
    assert.equal(result.url, null)
    assert.equal(sent.length, 1)
    assert.equal(sent[0][0], 'new.user@example.test')
    assert.equal(sent[0][1], 'Your Nexbridge HelpDesk invitation')

    const user = await pglite.query('SELECT id,name,email,role FROM users WHERE email=$1', ['new.user@example.test'])
    assert.deepEqual(user.rows[0], {
      id: user.rows[0].id,
      name: 'New Employee',
      email: 'new.user@example.test',
      role: 'employee',
    })

    const stored = await pglite.query("SELECT token_hash,purpose,expires_at > now() AS valid FROM account_tokens WHERE user_id=$1", [user.rows[0].id])
    const rawToken = new URLSearchParams(new URL(sent[0][2].split(' ').at(-1)).hash.slice(1)).get('token')
    assert.ok(rawToken)
    assert.equal(stored.rows.length, 1)
    assert.equal(stored.rows[0].token_hash, hashToken(rawToken))
    assert.notEqual(stored.rows[0].token_hash, rawToken)
    assert.equal(stored.rows[0].purpose, 'invite')
    assert.equal(stored.rows[0].valid, true)
    const event = (await pglite.query('SELECT actor_id,action,reason,details FROM account_activity WHERE user_id=$1', [user.rows[0].id])).rows[0]
    assert.equal(event.actor_id, 1)
    assert.equal(event.action, 'invited')
    assert.equal(event.reason, 'Approved onboarding request')
    assert.equal(event.details.email, 'new.user@example.test')
  } finally {
    await pglite.close()
  }
})

test('SMTP failure preserves the committed invitation and returns a secure fallback link', async () => {
  const { pglite, pool } = await createDatabase()
  try {
    const result = await runInvitation(validArgs, {
      env,
      createPoolFn: () => pool,
      createMailerFn: () => async () => { throw new Error('SMTP unavailable') },
    })

    assert.equal(result.delivery, 'failed')
    assert.ok(result.url.startsWith('https://helpdesk.example.test/activate#token='))
    const rawToken = new URLSearchParams(new URL(result.url).hash.slice(1)).get('token')
    const stored = await pglite.query('SELECT token_hash FROM account_tokens')
    assert.equal(stored.rows.length, 1)
    assert.equal(stored.rows[0].token_hash, hashToken(rawToken))
    assert.notEqual(stored.rows[0].token_hash, rawToken)
  } finally {
    await pglite.close()
  }
})


test('SMTP transport setup failure also returns the committed invitation link', async () => {
  const { pglite, pool } = await createDatabase()
  try {
    const result = await runInvitation(validArgs, {
      env,
      createPoolFn: () => pool,
      createMailerFn: () => { throw new Error('invalid SMTP configuration') },
    })
    assert.equal(result.delivery, 'failed')
    assert.ok(result.url.startsWith('https://helpdesk.example.test/activate#token='))
    const stored = await pglite.query('SELECT token_hash FROM account_tokens')
    const rawToken = new URLSearchParams(new URL(result.url).hash.slice(1)).get('token')
    assert.equal(stored.rows[0].token_hash, hashToken(rawToken))
  } finally {
    await pglite.close()
  }
})

test('missing mail configuration returns the invitation link for private manual delivery', async () => {
  const { pglite, pool } = await createDatabase()
  try {
    const result = await runInvitation(validArgs, {
      env,
      createPoolFn: () => pool,
      createMailerFn: () => null,
    })
    assert.equal(result.delivery, 'manual')
    assert.ok(result.url.startsWith('https://helpdesk.example.test/activate#token='))
  } finally {
    await pglite.close()
  }
})

test('reissuing an invitation replaces the prior token without leaving multiple active links', async () => {
  const { pglite, pool } = await createDatabase()
  const delivered = []
  try {
    const options = {
      env,
      createPoolFn: () => pool,
      createMailerFn: () => async (_to, _subject, body) => { delivered.push(body) },
    }
    await runInvitation(validArgs, options)
    await runInvitation(validArgs, options)

    const rows = await pglite.query("SELECT token_hash FROM account_tokens WHERE purpose='invite'")
    assert.equal(rows.rows.length, 1)
    const firstToken = new URLSearchParams(new URL(delivered[0].split(' ').at(-1)).hash.slice(1)).get('token')
    const secondToken = new URLSearchParams(new URL(delivered[1].split(' ').at(-1)).hash.slice(1)).get('token')
    assert.notEqual(firstToken, secondToken)
    assert.equal(rows.rows[0].token_hash, hashToken(secondToken))
  } finally {
    await pglite.close()
  }
})

test('ineligible existing account is not changed', async () => {
  const { pglite, pool } = await createDatabase()
  try {
    await pglite.query(
      "INSERT INTO users(name,email,role,password_hash) VALUES ('Existing User','new.user@example.test','employee','already-set')",
    )
    await assert.rejects(
      runInvitation(validArgs, {
        env,
        createPoolFn: () => pool,
        createMailerFn: () => null,
      }),
      /Account already active/,
    )
    const rows = await pglite.query("SELECT token_hash FROM account_tokens")
    assert.equal(rows.rows.length, 0)
    const user = await pglite.query("SELECT password_hash FROM users WHERE email='new.user@example.test'")
    assert.equal(user.rows[0].password_hash, 'already-set')
  } finally {
    await pglite.close()
  }
})

test('token persistence failure rolls back the newly inserted account', async () => {
  const pglite = new PGlite()
  const pool = poolAdapter(pglite, { failTokenInsert: true })
  await migrate(pool)
  try {
    await pglite.query("INSERT INTO users(name,email,role,password_hash) VALUES ('IT Administrator','it@example.test','administrator','password-hash')")
    await assert.rejects(
      runInvitation(validArgs, {
        env,
        createPoolFn: () => pool,
        createMailerFn: () => null,
      }),
      /simulated token persistence failure/,
    )
    const users = await pglite.query("SELECT id FROM users WHERE email='new.user@example.test'")
    assert.equal(users.rows.length, 0)
  } finally {
    await pglite.close()
  }
})


test('first IT invitation requires explicit bootstrap confirmation and is audited as a system event', async () => {
  const pglite = new PGlite()
  const pool = poolAdapter(pglite)
  await migrate(pool)
  try {
    const result = await runInvitation(['technician','initial-it@example.test','Initial IT'], {
      env: {
        APP_ORIGIN: 'https://helpdesk.example.test',
        INITIAL_IT_BOOTSTRAP_EMAIL: 'initial-it@example.test',
        INITIAL_IT_BOOTSTRAP_CONFIRM: 'true',
      },
      createPoolFn: () => pool,
      createMailerFn: () => null,
    })
    assert.equal(result.delivery, 'manual')
    const user = (await pglite.query("SELECT id,role FROM users WHERE email='initial-it@example.test'")).rows[0]
    assert.equal(user.role, 'technician')
    const event = (await pglite.query('SELECT actor_id,action,reason FROM account_activity WHERE user_id=$1',[user.id])).rows[0]
    assert.equal(event.actor_id, null)
    assert.equal(event.action, 'invited')
    assert.match(event.reason, /one-time bootstrap/)
    await assert.rejects(runInvitation(['technician','second-it@example.test','Second IT'], {
      env: {
        APP_ORIGIN: 'https://helpdesk.example.test',
        INITIAL_IT_BOOTSTRAP_EMAIL: 'second-it@example.test',
        INITIAL_IT_BOOTSTRAP_CONFIRM: 'true',
      },
      createPoolFn: () => pool,
      createMailerFn: () => null,
    }), /no IT account exists/)
    assert.equal((await pglite.query("SELECT id FROM users WHERE email='second-it@example.test'")).rows.length, 0)
  } finally { await pglite.close() }
})

test('normal invitations cannot bypass IT actor attribution', async () => {
  const { pglite, pool } = await createDatabase()
  try {
    let poolCreated = false
    await assert.rejects(runInvitation(validArgs, {
      env: { APP_ORIGIN: 'https://helpdesk.example.test' },
      createPoolFn: () => { poolCreated = true; return pool },
    }), /INVITE_ACTOR_EMAIL/)
    assert.equal(poolCreated, false)
    assert.equal((await pglite.query("SELECT id FROM users WHERE email='new.user@example.test'")).rows.length, 0)
  } finally { await pglite.close() }
})

test('missing database configuration fails without exposing invitation material', async () => {
  await assert.rejects(
    runInvitation(validArgs, {
      env,
      createPoolFn: () => { throw new Error('DATABASE_URL is required.') },
    }),
    /DATABASE_URL is required/,
  )
})
