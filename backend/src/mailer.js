/** @type {typeof import('nodemailer')} */
const nodemailer = require('nodemailer')

/**
 * Send a plain-text email through the configured SMTP transport.
 * @typedef {(to: string, subject: string, text: string) => Promise<import('nodemailer').SentMessageInfo>} Mailer
 */

/**
 * Create the optional SMTP mailer.
 * @param {NodeJS.ProcessEnv} [env=process.env]
 * @param {typeof nodemailer.createTransport} [createTransport=nodemailer.createTransport]
 * @returns {Mailer | null}
 */
function createMailer(env = process.env, createTransport = nodemailer.createTransport) {
  if (!env.SMTP_HOST || !env.SMTP_FROM) return null
  const transport = createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_SECURE === 'true',
    requireTLS: env.SMTP_SECURE !== 'true',
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } } : {}),
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  })
  /** @type {Mailer} */
  return async function send(to, subject, text) {
    return transport.sendMail({ from: env.SMTP_FROM, to, subject, text })
  }
}

module.exports = { createMailer }
