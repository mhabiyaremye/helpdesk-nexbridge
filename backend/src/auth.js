const express = require('express')
const { rateLimit, ipKeyGenerator } = require('express-rate-limit')
const { PostgresRateLimitStore } = require('./rate-limit-store')
const { transaction } = require('./db')
const { audit, issueLink } = require('./account-lifecycle')
const { SESSION_HOURS, COOKIE, HOST_COOKIE, token, hashToken, validToken, validEmail, validPassword, hashPassword, verifyPassword, cookieValue, cookieOptions, publicUser } = require('./security')
/**
 * Create an HTTP error consumed by the central Express error handler.
 * @param {number} status
 * @param {string} message
 * @returns {Error & { status: number }}
 */
function error(status, message) { return Object.assign(new Error(message), { status }) }
/**
 * @typedef {(to: string, subject: string, text: string) => Promise<import('nodemailer').SentMessageInfo>} Mailer
 * @typedef {{ id: number, name: string, email: string, role: string }} PublicUserRow
 * @typedef {{ id: number, name: string, email: string, role: string, password_hash: string | null }} LoginUserRow
 */

/**
 * Resolve a rate-limit key using the authenticated account where available.
 * @param {import('express').Request} req
 * @returns {string}
 */
function requestRateKey(req) {
  if (req.user && Number.isSafeInteger(req.user.id)) return 'user:' + req.user.id
  return 'ip:' + ipKeyGenerator(req.ip || '127.0.0.1')
}

/**
 * @param {number} max
 * @param {number} windowMs
 * @param {import('./rate-limit-store').PostgresRateLimitStore} store
 * @returns {import('express').RequestHandler}
 */
function limit(max, windowMs, store) {
  return rateLimit({
    windowMs, limit: max, standardHeaders:'draft-7', legacyHeaders:false,
    message:{error:'Too many requests. Try again later.'},
    keyGenerator: requestRateKey, store, passOnStoreError: false,
  })
}

/**
 * Resolve the identity-and-IP bucket for login and recovery requests.
 * @param {import('express').Request} req
 * @returns {string}
 */
function emailRateKey(req) {
  const raw = req.body && typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : ''
  const identity = validEmail(raw) ? hashToken(raw) : 'invalid'
  return 'identity:' + identity + ':ip:' + ipKeyGenerator(req.ip || '127.0.0.1')
}

/**
 * Use an identity-and-IP bucket in addition to a higher shared-IP ceiling.
 * This prevents one account from exhausting the login/recovery quota of
 * every colleague behind the same office NAT.
 * @param {number} max
 * @param {number} windowMs
 * @param {import('./rate-limit-store').PostgresRateLimitStore} store
 * @returns {import('express').RequestHandler}
 */
function limitByEmail(max, windowMs, store) {
  return rateLimit({
    windowMs, limit: max, standardHeaders:'draft-7', legacyHeaders:false,
    message:{error:'Too many requests. Try again later.'},
    keyGenerator: emailRateKey, store, passOnStoreError: false,
  })
}

/**
 * Resolve the token-and-IP bucket for activation/reset attempts.
 * @param {import('express').Request} req
 * @returns {string}
 */
function tokenRateKey(req) {
  const raw = req.body && req.body.token
  return 'token:' + (validToken(raw) ? hashToken(raw) : 'invalid') + ':ip:' + ipKeyGenerator(req.ip || '127.0.0.1')
}

/**
 * @param {number} max
 * @param {number} windowMs
 * @param {import('./rate-limit-store').PostgresRateLimitStore} store
 * @returns {import('express').RequestHandler}
 */
function limitByToken(max, windowMs, store) {
  return rateLimit({
    windowMs, limit: max, standardHeaders:'draft-7', legacyHeaders:false,
    message:{error:'Too many requests. Try again later.'},
    keyGenerator: tokenRateKey, store, passOnStoreError: false,
  })
}

/**
 * Register authentication routes.
 * @param {import('./db').DatabasePool} pool
 * @param {{ origin: string, secure: boolean, mail: Mailer | null, rateLimitSecret: string }} options
 * @returns {{ router: import('express').Router, requireUser: import('express').RequestHandler }}
 */
function authRoutes(pool, { origin, secure, mail, rateLimitSecret }) {
  const store = /** @type {(namespace: string) => PostgresRateLimitStore} */ (namespace => new PostgresRateLimitStore(pool, rateLimitSecret, namespace))
  const router = express.Router()
  const cookieName = secure ? HOST_COOKIE : COOKIE
  /**
   * Authenticate the session cookie and attach the safe public user record.
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async function requireUser(req,res,next) {
    const raw = cookieValue(req, cookieName)
    if (!validToken(raw)) return next(error(401, 'Please sign in.'))
    const result = await pool.query('SELECT u.id,u.name,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active AND u.password_hash IS NOT NULL', [hashToken(raw)])
    const row = /** @type {PublicUserRow | undefined} */ (result.rows[0])
    if (!row) return next(error(401,'Your session has expired. Please sign in.'))
    req.user = publicUser(row)
    next()
  }
  router.post('/register',limit(150,15*60*1000,store('auth:register')),async(req,res)=>{
    const name=typeof req.body.name==='string'?req.body.name.trim():''
    const email=typeof req.body.email==='string'?req.body.email.trim().toLowerCase():''
    if(!name||name.length>100||!validEmail(email))throw error(400,'Enter your full name and a valid email address.')
    await transaction(pool,async db=>{
      const created=await db.query("INSERT INTO users(name,email,role,active,account_state) VALUES ($1,$2,'employee',false,'pending') ON CONFLICT (email) DO NOTHING RETURNING id",[name,email])
      const createdUser = /** @type {{ id: number } | undefined} */ (created.rows[0])
      if(created.rowCount && createdUser)await audit(db,createdUser.id,null,'registered')
    })
    res.status(202).json({message:'If this address is eligible, IT will review the request. Contact IT to verify your identity and receive an activation link.'})
  })
  router.post('/login', limit(500, 15 * 60 * 1000,store('auth:login:ip')), limitByEmail(10, 15 * 60 * 1000,store('auth:login:identity')), async (req,res) => {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    const password = req.body.password
    if (!validEmail(email) || typeof password !== 'string' || !password || password.length > 128) throw error(401,'Invalid email or password.')
    const user = /** @type {LoginUserRow | undefined} */ ((await pool.query('SELECT * FROM users WHERE email=$1 AND active', [email])).rows[0])
    if (!await verifyPassword(password, user?.password_hash) || !user) throw error(401,'Invalid email or password.')
    const raw = token()
    await transaction(pool, async db => {
      // Lock the account and revalidate password state so concurrent reset cannot create a stale session.
      const locked = /** @type {{ password_hash: string | null, active: boolean } | undefined} */ ((await db.query('SELECT password_hash,active FROM users WHERE id=$1 FOR UPDATE',[user.id])).rows[0])
      if (!locked?.active || locked.password_hash !== user.password_hash) throw error(401,'Invalid email or password.')
      await db.query('DELETE FROM sessions WHERE expires_at<=now() OR token_hash=$1',[hashToken(cookieValue(req, cookieName))])
      await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+($3 * interval '1 hour'))",[hashToken(raw),user.id,SESSION_HOURS])
    })
    res.cookie(cookieName, raw, {...cookieOptions(secure), maxAge: SESSION_HOURS * 3600000}).json(publicUser(user))
  })
  router.get('/me',requireUser,(req,res)=>res.json(req.user))
  router.post('/logout',async(req,res)=>{
    const raw = cookieValue(req, cookieName)
    if(validToken(raw)) await pool.query('DELETE FROM sessions WHERE token_hash=$1',[hashToken(raw)])
    res.clearCookie(cookieName,cookieOptions(secure)).status(204).end()
  })
  router.post('/forgot-password',limit(300,15*60*1000,store('auth:recovery:ip')),limitByEmail(8,15*60*1000,store('auth:recovery:identity')),async(req,res)=>{
    const email = typeof req.body.email==='string'?req.body.email.trim().toLowerCase():''
    if (!validEmail(email)) throw error(400,'Enter a valid email address.')
    const eligible=await transaction(pool,async db=>{
      const user=/** @type {{ id: number, email: string, role: string } | undefined} */ ((await db.query("SELECT id,email,role FROM users WHERE email=$1 AND active AND account_state='approved' AND password_hash IS NOT NULL FOR UPDATE",[email])).rows[0])
      if(!user)return null
      const created=await db.query("INSERT INTO recovery_requests(user_id) VALUES ($1) ON CONFLICT (user_id) WHERE state='pending' DO NOTHING RETURNING id",[user.id])
      if(created.rowCount)await audit(db,user.id,null,'recovery_requested')
      return user
    })
    // Email is optional; the stored manual request survives server restarts.
    // Use a generic response for eligible, missing and disabled addresses.
    if (mail && eligible) {
      void (async()=>{
        const link = await transaction(pool,async db=>{
          const user=/** @type {{ id: number } | undefined} */ ((await db.query("SELECT id FROM users WHERE id=$1 AND active AND password_hash IS NOT NULL FOR UPDATE",[eligible.id])).rows[0])
          if(!user)return null
          return issueLink(db,user.id,'reset',origin)
        })
        if(link)await mail(eligible.email,'Nexbridge HelpDesk password reset','Use this link within 30 minutes to reset your password: '+link.url+'\nIf you did not request this, ignore this email.')
      })().catch(()=>console.error('Password recovery mail delivery failed; IT recovery request remains pending.'))
    }
    res.status(202).json({message:mail?'If eligible, your request was recorded. Check your email or contact IT for recovery.':'If eligible, your recovery request was recorded. Contact IT to verify your identity and receive a private reset link.'})
  })
  router.post('/change-password',requireUser,limit(8,15*60*1000,store('auth:change-password')),async(req,res)=>{
    const {currentPassword,password}=req.body
    if(!validPassword(password)||password===currentPassword||typeof currentPassword!=='string'||currentPassword.length>128)throw error(400,'Choose a different new password of 12–128 characters.')
    const currentUser = /** @type {Express.User} */ (req.user)
    const original=/** @type {{ password_hash: string } | undefined} */ ((await pool.query('SELECT password_hash FROM users WHERE id=$1 AND active',[currentUser.id])).rows[0])
    if(!original||!await verifyPassword(currentPassword,original.password_hash))throw error(400,'Current password is incorrect.')
    const replacement=await hashPassword(password)
    await transaction(pool,async db=>{
      const user=/** @type {{ password_hash: string | null, active: boolean } | undefined} */ ((await db.query('SELECT password_hash,active FROM users WHERE id=$1 FOR UPDATE',[currentUser.id])).rows[0])
      if(!user?.active||user.password_hash!==original.password_hash)throw error(409,'Your account changed. Sign in again.')
      await db.query('UPDATE users SET password_hash=$1,account_updated_at=now() WHERE id=$2',[replacement,currentUser.id])
      await db.query('DELETE FROM sessions WHERE user_id=$1',[currentUser.id])
      await db.query('DELETE FROM account_tokens WHERE user_id=$1',[currentUser.id])
      await db.query("UPDATE recovery_requests SET state='cancelled',updated_at=now() WHERE user_id=$1 AND state IN ('pending','issued')",[currentUser.id])
      await audit(db,currentUser.id,currentUser.id,'password_changed')
    })
    res.clearCookie(cookieName,cookieOptions(secure)).json({message:'Password changed. Sign in with your new password.'})
  })
  /**
   * Build the single-use invitation or password-reset handler.
   * @param {'invite' | 'reset'} purpose
   * @returns {import('express').RequestHandler}
   */
  function consume(purpose) {
    return async(req,res)=>{
      if (!validToken(req.body.token) || !validPassword(req.body.password)) throw error(400,'A valid link and password of 12–128 characters are required.')
      const digest=hashToken(req.body.token)
      const passwordHash=await hashPassword(req.body.password)
      await transaction(pool,async db=>{
        // Lock account before token deletion; reset, login and invitation operations serialize per user.
        const candidate=/** @type {{ user_id: number } | undefined} */ ((await db.query('SELECT user_id FROM account_tokens WHERE token_hash=$1 AND purpose=$2 AND expires_at>now()',[digest,purpose])).rows[0])
        if(!candidate) throw error(400,'This link is invalid or expired. Request a new link.')
        const user=/** @type {{ id: number, active: boolean, password_hash: string | null } | undefined} */ ((await db.query('SELECT id,active,password_hash FROM users WHERE id=$1 FOR UPDATE',[candidate.user_id])).rows[0])
        if(!user?.active || (purpose==='invite' ? Boolean(user.password_hash) : !user.password_hash)) throw error(400,'This link is invalid or expired.')
        const used=await db.query('DELETE FROM account_tokens WHERE token_hash=$1 AND purpose=$2 AND expires_at>now() RETURNING user_id',[digest,purpose])
        if(!used.rowCount) throw error(400,'This link is invalid or expired.')
        await db.query('UPDATE users SET password_hash=$1,account_updated_at=now() WHERE id=$2',[passwordHash,user.id])
        await db.query('DELETE FROM sessions WHERE user_id=$1',[user.id])
        await db.query('DELETE FROM account_tokens WHERE user_id=$1',[user.id])
        if(purpose==='reset')await db.query("UPDATE recovery_requests SET state='completed',updated_at=now() WHERE user_id=$1 AND state IN ('pending','issued')",[user.id])
        await audit(db,user.id,user.id,purpose==='invite'?'activated':'recovery_completed')
      })
      res.clearCookie(cookieName,cookieOptions(secure)).json({message:purpose==='invite'?'Account activated. Sign in with your new password.':'Password updated. Sign in again.'})
    }
  }
  router.post('/activate',limit(300,15*60*1000,store('auth:token:ip')),limitByToken(5,15*60*1000,store('auth:token:identity')),consume('invite'))
  router.post('/reset-password',limit(300,15*60*1000,store('auth:token:ip')),limitByToken(5,15*60*1000,store('auth:token:identity')),consume('reset'))
  return {router,requireUser}
}
module.exports={authRoutes,error,limit,limitByEmail,limitByToken}
