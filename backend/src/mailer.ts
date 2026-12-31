import type { Mailer } from './types/mailer'

const nodemailer = require('nodemailer') as typeof import('nodemailer')
type CreateTransport = typeof nodemailer.createTransport

/**
 * Create the optional SMTP mailer.
 * SMTP remains disabled unless both SMTP_HOST and SMTP_FROM are configured.
 */
function createMailer(
  env: NodeJS.ProcessEnv = process.env,
  createTransport: CreateTransport = nodemailer.createTransport,
): Mailer | null {
  const host = env.SMTP_HOST
  const from = env.SMTP_FROM
  if (!host || !from) return null

  const transport = createTransport({
    host,
    port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_SECURE === 'true',
    requireTLS: env.SMTP_SECURE !== 'true',
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } } : {}),
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  })

  return async function send(to: string, subject: string, text: string) {
    return transport.sendMail({ from, to, subject, text })
  }
}

module.exports = { createMailer }
