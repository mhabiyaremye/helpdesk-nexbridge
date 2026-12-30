const test = require('node:test')
const assert = require('node:assert/strict')
const { main } = require('../dist/migrate')

test('migration CLI runs migrations, logs success, and closes its pool', async () => {
  const calls = []
  const pool = {
    end: async () => calls.push('end'),
  }
  const messages = []

  await main({
    createPoolFn: () => pool,
    migrateFn: async (receivedPool) => {
      assert.equal(receivedPool, pool)
      calls.push('migrate')
    },
    log: (message) => messages.push(message),
  })

  assert.deepEqual(calls, ['migrate', 'end'])
  assert.deepEqual(messages, ['Database migrations applied.'])
})

test('migration CLI closes its pool and rethrows migration failures', async () => {
  const failure = new Error('simulated migration failure')
  let poolClosed = false

  await assert.rejects(
    main({
      createPoolFn: () => ({
        end: async () => {
          poolClosed = true
        },
      }),
      migrateFn: async () => {
        throw failure
      },
      log: () => assert.fail('success must not be logged after a failure'),
    }),
    failure,
  )

  assert.equal(poolClosed, true)
})
