const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { start } = require('../dist/server')

function runtimePool(calls) {
  return {
    query: async () => ({ rows: [{ role: 'helpdesk_runtime' }], rowCount: 1 }),
    connect: async () => { throw new Error('not used') },
    end: async () => { calls.push('pool:end') },
  }
}

function listeningServer(calls, { failure } = {}) {
  const server = new EventEmitter()
  server.close = callback => {
    calls.push('server:close')
    callback?.()
  }
  queueMicrotask(() => {
    if (failure) server.emit('error', failure)
    else {
      calls.push('server:listening')
      server.emit('listening')
    }
  })
  return server
}

function startupOptions(calls, overrides = {}) {
  const pool = runtimePool(calls)
  return {
    env: {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://runtime-role.invalid/helpdesk',
      APP_DB_ROLE: 'helpdesk_runtime',
      APP_ORIGIN: 'https://helpdesk.example.test',
      PORT: '3100',
    },
    createPoolFn: () => {
      calls.push('pool:create')
      return pool
    },
    verifyRuntimeRoleFn: async (receivedPool, role) => {
      calls.push('role:verify')
      assert.equal(receivedPool, pool)
      assert.equal(role, 'helpdesk_runtime')
    },
    createMailerFn: () => ({ send: async () => undefined }),
    createAppFn: (receivedPool, options) => {
      calls.push('app:create')
      assert.equal(receivedPool, pool)
      assert.equal(options.secure, true)
      assert.equal(options.serveFrontend, true)
      assert.equal(options.origin, 'https://helpdesk.example.test')
      return {
        listen: (port, host, onListening) => {
          calls.push('server:listen')
          assert.equal(port, 3100)
          assert.equal(host, '0.0.0.0')
          const server = listeningServer(calls, overrides.listener || {})
          if (onListening) server.once('listening', onListening)
          return server
        },
      }
    },
    registerSignalHandlers: false,
    log: message => calls.push(message),
    ...overrides.options,
  }
}

test('production web startup uses only runtime dependencies and does not require a migration credential', async () => {
  const calls = []
  const options = startupOptions(calls)
  await start(options)

  assert.equal(Object.hasOwn(options.env, 'MIGRATOR_DATABASE_URL'), false)
  assert.deepEqual(calls, [
    'pool:create',
    'role:verify',
    'app:create',
    'server:listen',
    'server:listening',
    'HelpDesk API listening.',
  ])
})

test('startup closes the runtime pool and never listens when runtime-role verification fails', async () => {
  const calls = []
  const failure = new Error('runtime role mismatch')

  await assert.rejects(
    start({
      ...startupOptions(calls),
      verifyRuntimeRoleFn: async () => {
        calls.push('role:verify')
        throw failure
      },
    }),
    failure,
  )

  assert.deepEqual(calls, ['pool:create', 'role:verify', 'server:listen', 'pool:end'])
})

test('startup closes the runtime pool when application construction fails', async () => {
  const calls = []
  const failure = new Error('invalid application configuration')

  await assert.rejects(
    start({
      ...startupOptions(calls),
      createAppFn: () => {
        calls.push('app:create')
        throw failure
      },
    }),
    failure,
  )

  assert.deepEqual(calls, ['pool:create', 'role:verify', 'app:create', 'pool:end'])
})

test('startup closes the listener and runtime pool when the HTTP listener emits an asynchronous error', async () => {
  const calls = []
  const failure = Object.assign(new Error('address already in use'), { code: 'EADDRINUSE' })

  await assert.rejects(
    start(startupOptions(calls, { listener: { failure } })),
    failure,
  )

  assert.deepEqual(calls, [
    'pool:create',
    'role:verify',
    'app:create',
    'server:listen',
    'server:close',
    'pool:end',
  ])
})

test('startup closes the runtime pool when app.listen throws synchronously', async () => {
  const calls = []
  const failure = new Error('listener could not be created')

  await assert.rejects(
    start({
      ...startupOptions(calls),
      createAppFn: () => ({
        listen: () => {
          calls.push('server:listen')
          throw failure
        },
      }),
    }),
    failure,
  )

  assert.deepEqual(calls, ['pool:create', 'role:verify', 'pool:end'])
})
