const { randomBytes, createHash, scrypt, timingSafeEqual } = require('node:crypto')
const { promisify } = require('node:util')
const derive = promisify(scrypt)
const options = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const SESSION_HOURS = 12
const COOKIE = 'hd_session'
const token = () => randomBytes(32).toString('base64url')
const hashToken = value => createHash('sha256').update(value).digest('hex')
const validToken = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)
const validEmail = value => typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
const validPassword = value => typeof value === 'string' && value.length >= 12 && value.length <= 128
async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const result = await derive(password, salt, 64, options)
  return salt + ':' + result.toString('hex')
}
async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || password.length > 128) return false
  const encoded = stored || ('0'.repeat(32) + ':' + '0'.repeat(128))
  const [salt, expected] = encoded.split(':')
  if (!/^[0-9a-f]{32}$/.test(salt || '') || !/^[0-9a-f]{128}$/.test(expected || '')) return false
  const actual = await derive(password, salt, 64, options)
  return Boolean(stored) && timingSafeEqual(Buffer.from(expected, 'hex'), actual)
}
function cookieValue(req) {
  const match = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(COOKIE + '='))
  return match ? match.slice(COOKIE.length + 1) : ''
}
function cookieOptions(secure) { return { httpOnly: true, secure, sameSite: 'lax', path: '/' } }
const publicUser = row => ({ id: row.id, name: row.name, email: row.email, role: row.role })
module.exports = { SESSION_HOURS, COOKIE, token, hashToken, validToken, validEmail, validPassword, hashPassword, verifyPassword, cookieValue, cookieOptions, publicUser }
