import type { SentMessageInfo } from 'nodemailer'

export type Mailer = (
  to: string,
  subject: string,
  text: string,
) => Promise<SentMessageInfo>
