require('dotenv').config()
const { createPool, transaction } = require('./db')
const { validEmail, token, hashToken } = require('./security')
const { createMailer } = require('./mailer')
async function main() {
  const [role, rawEmail, name] = process.argv.slice(2)
  const email = rawEmail?.trim().toLowerCase()
  if (!['employee','technician'].includes(role) || !validEmail(email) || !name?.trim() || name.trim().length > 100) throw new Error('Usage: npm run invite -- employee email@example.com "Full Name"')
  if (!process.env.APP_ORIGIN) throw new Error('APP_ORIGIN is required.')
  const pool = createPool()
  try {
    const raw = token()
    await transaction(pool, async db => {
      const existing = (await db.query('SELECT id,role,password_hash,active FROM users WHERE email=$1 FOR UPDATE', [email])).rows[0]
      if (existing && (!existing.active || existing.password_hash || existing.role !== role)) throw new Error('Account already active, disabled, or assigned another role. No changes made.')
      const id = existing?.id || (await db.query('INSERT INTO users(name,email,role) VALUES ($1,$2,$3) RETURNING id', [name.trim(),email,role])).rows[0].id
      await db.query("DELETE FROM account_tokens WHERE user_id=$1 AND purpose='invite'", [id])
      await db.query("INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,'invite',now()+interval '24 hours')", [hashToken(raw),id])
    })
    const url = new URL('/activate', process.env.APP_ORIGIN)
    url.hash = 'token=' + raw
    const mail = createMailer()
    if (mail) {
      await mail(email,'Your Nexbridge HelpDesk invitation', 'Activate your account within 24 hours: ' + url.href)
      console.log('Invitation accepted by the configured mail server.')
    } else {
      console.log('Share this single-use invitation privately with the admitted user (expires in 24 hours):\n' + url.href)
    }
  } finally { await pool.end() }
}
main().catch(error => { console.error(error.message.startsWith('Usage:') || error.message.startsWith('Account already') ? error.message : 'Invitation failed. Verify configuration before retrying.'); process.exitCode = 1 })
