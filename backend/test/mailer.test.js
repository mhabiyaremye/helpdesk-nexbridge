const test = require('node:test')
const assert = require('node:assert/strict')
const { createMailer } = require('../src/mailer')

test('mailer remains disabled when required SMTP settings are missing', () => {
  assert.equal(createMailer({ SMTP_FROM: 'helpdesk@example.test' }), null)
  assert.equal(createMailer({ SMTP_HOST: 'smtp.example.test' }), null)
})

test('mailer factory returns a sender when SMTP is configured', () => {
  const mail = createMailer({
    SMTP_HOST: 'smtp.example.test',
    SMTP_FROM: 'helpdesk@example.test',
  })

  assert.equal(typeof mail, 'function')
})
