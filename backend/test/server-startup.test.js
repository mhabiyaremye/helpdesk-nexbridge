const test = require('node:test')
const assert = require('node:assert/strict')
const { start } = require('../dist/server')

function runtimePool(calls) {
  return {
    query: async () => ({ rows: [{ role: 'helpdesk_runtime' }], rowCount: 1 }),
    connect: async () => { throw new Error('not used') },
    end: async () => { calls.push('pool:end') },
  }
}

test('production web startup uses only runtime dependencies and does not require a migration credential', async () => {
  const calls = []
  let appOptions
  let receivedPool
  const env = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://runtime-role.invalid/helpdesk',
    APP_DB_ROLE: 'helpdesk_runtime',
    APP_ORIGIN: 'https://helpdesk.example.test',
    PORT: '3100',
  }

  await start({
    env,
    createPoolFn: () => {
      calls.push('pool:create')
      receivedPool = runtimePool(calls)
      return receivedPool
    },
    verifyRuntimeRoleFn: async (pool, role) => {
      calls.push('role:verify')
      assert.equal(pool, receivedPool)
      assert.equal(role, 'helpdesk_runtime')
    },
    createMailerFn: () => ({ send: async () => undefined }),
    createAppFn: (pool, options) => {
      calls.push('app:create')
      assert.equal(pool, receivedPool)
      appOptions = options
      return {
        listen: (port, host, onListening) => {
          calls.push('server:listen')
          assert.equal(port, 3100)
          assert.equal(host, '0.0.0.0')
          onListening()
          return { close: callback => callback() }
        },
      }
    },
    registerSignalHandlers: false,
    log: message => calls.push(message),
  })

  assert.equal(Object.hasOwn(env, 'MIGRATOR_DATABASE_URL'), false)
  assert.equal(appOptions.secure, true)
  assert.equal(appOptions.serveFrontend, true)
  assert.equal(appOptions.origin, 'https://helpdesk.example.test')
  assert.deepEqual(calls, [
    'pool:create',
    'role:verify',
    'app:create',
    'server:listen',
    'HelpDesk API listening.',
  ])
})

test('production web startup closes the runtime pool and never listens when role verification fails', async () => {
  const calls = []
  const failure = new Error('runtime role mismatch')
  const pool = runtimePool(calls)

  await assert.rejects(
    start({
      env: {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://wrong-role.invalid/helpdesk',
        APP_DB_ROLE: 'helpdesk_runtime',
        APP_ORIGIN: 'https://helpdesk.example.test',
      },
      createPoolFn: () => pool,
      verifyRuntimeRoleFn: async () => {
        calls.push('role:verify')
        throw failure
      },
      createAppFn: () => {
        calls.push('app:create')
        assert.fail('application must not be created after role verification fails')
      },
      registerSignalHandlers: false,
    }),
    failure,
  )

  assert.deepEqual(calls, ['role:verify', 'pool:end'])
})
