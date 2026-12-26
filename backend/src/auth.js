const express = require('express')
const { rateLimit } = require('express-rate-limit')
const { transaction } = require('./db')
const { SESSION_HOURS, COOKIE, token, hashToken, validToken, validEmail, validPassword, hashPassword, verifyPassword, cookieValue, cookieOptions, publicUser } = require('./security')
function error(status, message) { return Object.assign(new Error(message), { status }) }
function limit(max, windowMs) {
  return rateLimit({ windowMs, limit: max, standardHeaders:'draft-7', legacyHeaders:false, message:{error:'Too many requests. Try again later.'} })
}
function authRoutes(pool, { origin, secure, mail }) {
  const router = express.Router()
  async function requireUser(req,res,next) {
    const raw = cookieValue(req)
    if (!validToken(raw)) return next(error(401, 'Please sign in.'))
    const result = await pool.query('SELECT u.id,u.name,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active AND u.password_hash IS NOT NULL', [hashToken(raw)])
    if (!result.rows[0]) return next(error(401,'Your session has expired. Please sign in.'))
    req.user = publicUser(result.rows[0])
    next()
  }
  router.post('/login', limit(15, 15 * 60 * 1000), async (req,res) => {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    const password = req.body.password
    if (!validEmail(email) || typeof password !== 'string' || !password || password.length > 128) throw error(401,'Invalid email or password.')
    const user = (await pool.query('SELECT * FROM users WHERE email=$1 AND active', [email])).rows[0]
    if (!await verifyPassword(password, user?.password_hash) || !user) throw error(401,'Invalid email or password.')
    const raw = token()
    await transaction(pool, async db => {
      // Lock the account and revalidate password state so concurrent reset cannot create a stale session.
      const locked = (await db.query('SELECT password_hash,active FROM users WHERE id=$1 FOR UPDATE',[user.id])).rows[0]
      if (!locked?.active || locked.password_hash !== user.password_hash) throw error(401,'Invalid email or password.')
      await db.query('DELETE FROM sessions WHERE expires_at<=now() OR token_hash=$1',[hashToken(cookieValue(req))])
      await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+($3 * interval '1 hour'))",[hashToken(raw),user.id,SESSION_HOURS])
    })
    res.cookie(COOKIE, raw, {...cookieOptions(secure), maxAge: SESSION_HOURS * 3600000}).json(publicUser(user))
  })
  router.get('/me',requireUser,(req,res)=>res.json(req.user))
  router.post('/logout',async(req,res)=>{
    const raw = cookieValue(req)
    if(validToken(raw)) await pool.query('DELETE FROM sessions WHERE token_hash=$1',[hashToken(raw)])
    res.clearCookie(COOKIE,cookieOptions(secure)).status(204).end()
  })
  router.post('/forgot-password',limit(5,15*60*1000),async(req,res)=>{
    if (!mail) throw error(503,'Password recovery email is unavailable. Contact IT support.')
    const email = typeof req.body.email==='string'?req.body.email.trim().toLowerCase():''
    if (!validEmail(email)) throw error(400,'Enter a valid email address.')
    const raw = token()
    const eligible = await transaction(pool,async db=>{
      const user=(await db.query('SELECT id,email FROM users WHERE email=$1 AND active AND password_hash IS NOT NULL FOR UPDATE',[email])).rows[0]
      if (!user) return null
      await db.query("DELETE FROM account_tokens WHERE user_id=$1 AND purpose='reset'",[user.id])
      await db.query("INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,'reset',now()+interval '30 minutes')",[hashToken(raw),user.id])
      return user.email
    })
    // Generic response, never disclose whether the address has an account.
    if (eligible) {
      const url = new URL('/reset-password',origin)
      url.hash='token='+raw
      void Promise.resolve().then(()=>mail(eligible,'Nexbridge HelpDesk password reset','Use this link within 30 minutes to reset your password: '+url.href+'\nIf you did not request this, ignore this email.')).catch(()=>console.error('Password recovery mail delivery failed.'))
    }
    res.status(202).json({message:'If your account is eligible, a password reset link will be sent. Check your inbox or contact IT.'})
  })
  function consume(purpose) {
    return async(req,res)=>{
      if (!validToken(req.body.token) || !validPassword(req.body.password)) throw error(400,'A valid link and password of 12–128 characters are required.')
      const digest=hashToken(req.body.token)
      const passwordHash=await hashPassword(req.body.password)
      await transaction(pool,async db=>{
        // Lock account before token deletion; reset, login and invitation operations serialize per user.
        const candidate=(await db.query('SELECT user_id FROM account_tokens WHERE token_hash=$1 AND purpose=$2 AND expires_at>now()',[digest,purpose])).rows[0]
        if(!candidate) throw error(400,'This link is invalid or expired. Request a new link.')
        const user=(await db.query('SELECT id,active,password_hash FROM users WHERE id=$1 FOR UPDATE',[candidate.user_id])).rows[0]
        if(!user?.active || (purpose==='invite' ? Boolean(user.password_hash) : !user.password_hash)) throw error(400,'This link is invalid or expired.')
        const used=await db.query('DELETE FROM account_tokens WHERE token_hash=$1 AND purpose=$2 AND expires_at>now() RETURNING user_id',[digest,purpose])
        if(!used.rowCount) throw error(400,'This link is invalid or expired.')
        await db.query('UPDATE users SET password_hash=$1 WHERE id=$2',[passwordHash,user.id])
        await db.query('DELETE FROM sessions WHERE user_id=$1',[user.id])
        await db.query('DELETE FROM account_tokens WHERE user_id=$1',[user.id])
      })
      res.clearCookie(COOKIE,cookieOptions(secure)).json({message:purpose==='invite'?'Account activated. Sign in with your new password.':'Password updated. Sign in again.'})
    }
  }
  router.post('/activate',limit(10,15*60*1000),consume('invite'))
  router.post('/reset-password',limit(10,15*60*1000),consume('reset'))
  return {router,requireUser}
}
module.exports={authRoutes,error,limit}
