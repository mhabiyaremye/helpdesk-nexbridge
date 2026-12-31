const { test } = require('node:test')
const assert = require('node:assert/strict')
const { PGlite } = require('@electric-sql/pglite')
const { migrate } = require('../src/db')
const { hashToken } = require('../src/security')
const { main } = require('../dist/bootstrap-admin.js')

function poolAdapter(database) {
  const query = async (sql, params = []) => {
    if (sql.startsWith('SELECT pg_advisory_xact_lock')) return { rows: [], rowCount: 1 }
    if (!params.length && (
      sql.includes('CREATE TABLE users (') ||
      sql.startsWith('ALTER TABLE users ADD COLUMN account_state') ||
      sql.startsWith('ALTER TABLE users DROP CONSTRAINT users_role_check') ||
      sql.startsWith('CREATE FUNCTION protect_last_active_administrator')
    )) {
      await database.exec(sql)
      return { rows: [], rowCount: 0 }
    }
    const result = await database.query(sql, params)
    return { rows: result.rows, rowCount: result.rows.length || result.affectedRows || 0 }
  }
  return { query, connect: async () => ({ query, release() {} }), end: async () => {} }
}

async function setup() {
  const database = new PGlite()
  const pool = poolAdapter(database)
  await migrate(pool)
  return { database, pool }
}

test('bootstrap requires explicit confirmation before opening the database', async () => {
  let opened = false
  await assert.rejects(main({
    env: { ADMIN_BOOTSTRAP_EMAIL: 'it@example.test' },
    createPoolFn: () => { opened = true; throw new Error('unexpected pool creation') },
  }), /Explicit confirmation required/)
  assert.equal(opened, false)
})

test('bootstrap promotes only an activated technician and is one-time', async () => {
  const { database, pool } = await setup()
  try {
    const inserted = await database.query(
      "INSERT INTO users(name,email,role,password_hash) VALUES ('Initial IT','it@example.test','technician','password-hash') RETURNING id",
    )
    await database.query(
      'INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval \'1 hour\')',
      [hashToken('bootstrap-existing-session'), inserted.rows[0].id],
    )
    let logged = ''
    await main({
      confirm: true,
      env: { ADMIN_BOOTSTRAP_EMAIL: ' IT@example.test ' },
      createPoolFn: () => pool,
      log: message => { logged = message },
    })
    const user = (await database.query("SELECT role,active FROM users WHERE email='it@example.test'")).rows[0]
    assert.deepEqual(user, { role: 'administrator', active: true })
    assert.equal((await database.query('SELECT token_hash FROM sessions WHERE user_id=$1', [inserted.rows[0].id])).rows.length, 0)
    assert.match(logged, /Initial IT/)
    const event = (await database.query("SELECT actor_id,action,reason,details FROM account_activity WHERE user_id=(SELECT id FROM users WHERE email='it@example.test')")).rows[0]
    assert.equal(event.actor_id, null)
    assert.equal(event.action, 'administrator_bootstrapped')
    assert.match(event.reason, /one-time bootstrap/)
    assert.equal(event.details.email, 'it@example.test')
    await assert.rejects(main({
      confirm: true,
      env: { ADMIN_BOOTSTRAP_EMAIL: 'it@example.test' },
      createPoolFn: () => pool,
      log: () => {},
    }), /active administrator already exists/)
  } finally {
    await database.close()
  }
})

test('bootstrap refuses employee, inactive and unactivated accounts', async () => {
  for (const account of [
    { role: 'employee', active: true, password: 'password-hash' },
    { role: 'technician', active: false, password: 'password-hash' },
    { role: 'technician', active: true, password: null },
  ]) {
    const { database, pool } = await setup()
    try {
      await database.query(
        'INSERT INTO users(name,email,role,active,account_state,password_hash) VALUES ($1,$2,$3,$4,$5,$6)',
        ['Candidate', 'candidate@example.test', account.role, account.active, account.active ? 'approved' : 'disabled', account.password],
      )
      await assert.rejects(main({
        confirm: true,
        env: { ADMIN_BOOTSTRAP_EMAIL: 'candidate@example.test' },
        createPoolFn: () => pool,
        log: () => {},
      }), /active, activated technician/)
    } finally {
      await database.close()
    }
  }
})
