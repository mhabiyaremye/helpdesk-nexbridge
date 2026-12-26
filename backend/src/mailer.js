const nodemailer = require('nodemailer')
function createMailer(env = process.env) {
  if (!env.SMTP_HOST || !env.SMTP_FROM) return null
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), secure: env.SMTP_SECURE === 'true',
    requireTLS: env.SMTP_SECURE !== 'true',
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } } : {}),
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
  })
  return async function send(to, subject, text) {
    return transport.sendMail({ from: env.SMTP_FROM, to, subject, text })
  }
}
module.exports = { createMailer }
