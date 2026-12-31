const test = require('node:test')
const assert = require('node:assert/strict')
const { createMailer } = require('../dist/mailer.js')

test('mailer remains disabled when required SMTP settings are missing', () => {
  assert.equal(createMailer({ SMTP_FROM: 'helpdesk@example.test' }), null)
  assert.equal(createMailer({ SMTP_HOST: 'smtp.example.test' }), null)
})

test('mailer configures the transport and forwards the email payload', async () => {
  let transportOptions
  let sentMessage

  const mail = createMailer(
    {
      SMTP_HOST: 'smtp.example.test',
      SMTP_PORT: '465',
      SMTP_SECURE: 'true',
      SMTP_USER: 'mailer-user',
      SMTP_PASSWORD: 'mailer-password',
      SMTP_FROM: 'helpdesk@example.test',
    },
    (options) => {
      transportOptions = options
      return {
        sendMail: async (message) => {
          sentMessage = message
          return { messageId: 'test-message-id' }
        },
      }
    },
  )

  assert.equal(typeof mail, 'function')
  assert.deepEqual(transportOptions, {
    host: 'smtp.example.test',
    port: 465,
    secure: true,
    requireTLS: false,
    auth: { user: 'mailer-user', pass: 'mailer-password' },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  })

  const result = await mail(
    'recipient@example.test',
    'Help desk update',
    'Your ticket has been updated.',
  )

  assert.deepEqual(sentMessage, {
    from: 'helpdesk@example.test',
    to: 'recipient@example.test',
    subject: 'Help desk update',
    text: 'Your ticket has been updated.',
  })
  assert.deepEqual(result, { messageId: 'test-message-id' })
})
