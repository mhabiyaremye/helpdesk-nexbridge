interface SmtpTransportOptions {
  host: string
  port: number
  secure: boolean
  requireTLS: boolean
  auth?: {
    user: string
    pass?: string
  }
  connectionTimeout: number
  greetingTimeout: number
  socketTimeout: number
}

interface MailMessage {
  from: string
  to: string
  subject: string
  text: string
}

export interface SentMessageInfo {
  messageId: string
  [key: string]: unknown
}

interface SmtpTransport {
  sendMail(message: MailMessage): Promise<SentMessageInfo>
}

type CreateTransport = (options: SmtpTransportOptions) => SmtpTransport

export type Mailer = (
  to: string,
  subject: string,
  text: string,
) => Promise<SentMessageInfo>

const nodemailer = require('nodemailer') as {
  createTransport: CreateTransport
}

/**
 * Create the optional SMTP mailer.
 * SMTP remains disabled unless both SMTP_HOST and SMTP_FROM are configured.
 */
export function createMailer(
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
