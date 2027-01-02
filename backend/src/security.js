const { randomBytes, createHash, scrypt, timingSafeEqual } = require('node:crypto')
const options = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const SESSION_HOURS = 8
const COOKIE = 'hd_session'
const HOST_COOKIE = '__Host-hd_session'
const token = () => randomBytes(32).toString('base64url')
/** @param {string} value */
const hashToken = value => createHash('sha256').update(value).digest('hex')

/** @param {unknown} value @returns {value is string} */
const validToken = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)
/** @param {unknown} value @returns {value is string} */
const validEmail = value => typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
/** @param {unknown} value @returns {value is string} */
const validPassword = value => typeof value === 'string' && value.length >= 12 && value.length <= 128

/**
 * @param {string} password
 * @param {string} salt
 * @param {number} keyLength
 * @param {import('node:crypto').ScryptOptions} scryptOptions
 * @returns {Promise<Buffer>}
 */
function derive(password, salt, keyLength, scryptOptions) {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, scryptOptions, (error, derivedKey) => {
      if (error) reject(error)
      else resolve(derivedKey)
    })
  })
}

/** @param {string} password */
async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const result = await derive(password, salt, 64, options)
  return salt + ':' + result.toString('hex')
}

/** @param {string} password @param {string | null | undefined} stored */
async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || password.length > 128) return false
  const encoded = stored || ('0'.repeat(32) + ':' + '0'.repeat(128))
  const [salt, expected] = encoded.split(':')
  if (!/^[0-9a-f]{32}$/.test(salt || '') || !/^[0-9a-f]{128}$/.test(expected || '')) return false
  const actual = await derive(password, salt, 64, options)
  return Boolean(stored) && timingSafeEqual(Buffer.from(expected, 'hex'), actual)
}

/** @param {import('node:http').IncomingMessage} req */
function cookieValue(req, cookieName = COOKIE) {
  const match = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(cookieName + '='))
  return match ? match.slice(cookieName.length + 1) : ''
}

/**
 * Build the session cookie options used by Express.
 * @param {boolean} secure
 * @returns {import('express').CookieOptions}
 */
function cookieOptions(secure) { return { httpOnly: true, secure, sameSite: 'lax', path: '/' } }

/**
 * @param {{id: number, name: string, email: string, role: string}} row
 * @returns {{id: number, name: string, email: string, role: string}}
 */
const publicUser = row => ({ id: row.id, name: row.name, email: row.email, role: row.role })

module.exports = { SESSION_HOURS, COOKIE, HOST_COOKIE, token, hashToken, validToken, validEmail, validPassword, hashPassword, verifyPassword, cookieValue, cookieOptions, publicUser }
