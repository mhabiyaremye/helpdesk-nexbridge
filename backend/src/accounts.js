const express = require('express')
const { transaction } = require('./db')
const { error, limit } = require('./auth')
const { audit, issueLink } = require('./account-lifecycle')

/**
 * @param {Express.User | undefined} user
 */
const isIT = user => user?.role === 'technician' || user?.role === 'administrator'
/**
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
const technician = (req, res, next) => isIT(req.user)
  ? next()
  : next(error(403, 'IT account management is required.'))
/**
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
const administrator = (req, res, next) => req.user?.role === 'administrator'
  ? next()
  : next(error(403, 'IT administrator access is required.'))

/**
 * @param {string | string[]} value
 * @returns {number}
 */
function accountId(value) {
  const id = Number(value)
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) throw error(404, 'Account not found.')
  return id
}

/**
 * @param {unknown} value
 * @param {boolean} [required]
 * @returns {string}
 */
function requiredReason(value, required = false) {
  if (typeof value !== 'string') {
    if (required) throw error(400, 'Provide a reason for this account change.')
    return ''
  }
  const reason = value.trim()
  if ((required && reason.length < 5) || reason.length > 500) {
    throw error(400, 'The reason must be between 5 and 500 characters.')
  }
  return reason
}

/**
 * @param {import('./db').DatabasePool} pool
 * @param {{ origin: string }} options
 * @returns {import('express').Router}
 */
function accountRoutes(pool, { origin }) {
  const router = express.Router()
  router.use('/accounts', technician)

  router.get('/accounts', async (req, res) => {
    const result = await pool.query(`SELECT u.id,u.name,u.email,u.account_state AS "status",u.password_hash IS NOT NULL AS activated,u.created_at AS "createdAt",u.account_updated_at AS "updatedAt",
      (SELECT max(r.created_at) FROM recovery_requests r WHERE r.user_id=u.id AND r.state='pending') AS "recoveryRequestedAt"
      FROM users u WHERE u.role='employee' ORDER BY CASE WHEN u.account_state='pending' THEN 0 ELSE 1 END,u.account_updated_at DESC,u.id DESC`)
    res.json(result.rows)
  })

  router.get('/accounts/:id/activity', async (req, res) => {
    const id = accountId(req.params.id)
    if (!(await pool.query("SELECT id FROM users WHERE id=$1 AND role='employee'", [id])).rowCount) {
      throw error(404, 'Employee account not found.')
    }
    res.json((await pool.query(`SELECT a.id::text,a.action,a.reason,a.details,a.created_at AS "createdAt",
      u.name AS "actorName",u.email AS "actorEmail"
      FROM account_activity a LEFT JOIN users u ON u.id=a.actor_id
      WHERE a.user_id=$1 ORDER BY a.created_at DESC,a.id DESC LIMIT 100`, [id])).rows)
  })

  router.post('/accounts/:id/action', limit(50, 15 * 60 * 1000), async (req, res) => {
    const id = accountId(req.params.id)
    const { action, identityVerified } = req.body
    const allowed = ['approve', 'reject', 'disable', 'enable', 'activation', 'recovery', 'reconsider']
    if (!allowed.includes(action)) throw error(400, 'Choose a valid account action.')
    if (['approve', 'activation', 'recovery', 'enable', 'reconsider'].includes(action) && identityVerified !== true) {
      throw error(400, 'Verify the employee’s identity before continuing.')
    }
    const reason = requiredReason(req.body.reason, ['reject', 'disable', 'enable', 'reconsider'].includes(action))
    const actor = /** @type {Express.User} */ (req.user)
    if (actor.id === id) throw error(409, 'You cannot change your own account through employee account management.')

    const result = await transaction(pool, async db => {
      const user = /** @type {{ id: number, account_state: string, active: boolean, password_hash: string | null } | undefined} */ (
        (await db.query("SELECT id,account_state,active,password_hash FROM users WHERE id=$1 AND role='employee' FOR UPDATE", [id])).rows[0]
      )
      if (!user) throw error(404, 'Employee account not found.')
      const before = user.account_state
      let after = before
      /** @type {{ url: string, expiresAt: Date | string } | null} */ let link = null
      /** @type {string} */ let event

      if (action === 'approve') {
        if (before !== 'pending') throw error(409, 'This request is no longer pending.')
        after = 'approved'
        await db.query("UPDATE users SET account_state='approved',active=true,account_updated_at=now() WHERE id=$1", [id])
        link = await issueLink(db, id, 'invite', origin)
        event = 'approved'
      } else if (action === 'reject') {
        if (before !== 'pending') throw error(409, 'Only pending requests can be rejected.')
        after = 'rejected'
        await db.query("UPDATE users SET account_state='rejected',active=false,account_updated_at=now() WHERE id=$1", [id])
        event = 'rejected'
      } else if (action === 'reconsider') {
        if (before !== 'rejected') throw error(409, 'Only rejected requests can be reconsidered.')
        after = 'pending'
        await db.query("UPDATE users SET account_state='pending',active=false,account_updated_at=now() WHERE id=$1", [id])
        event = 'reopened'
      } else if (action === 'disable') {
        if (before !== 'approved') throw error(409, 'Only approved accounts can be disabled.')
        after = 'disabled'
        await db.query("UPDATE users SET account_state='disabled',active=false,account_updated_at=now() WHERE id=$1", [id])
        await db.query('DELETE FROM sessions WHERE user_id=$1', [id])
        await db.query('DELETE FROM account_tokens WHERE user_id=$1', [id])
        await db.query("UPDATE recovery_requests SET state='cancelled',updated_at=now(),handled_by=$2 WHERE user_id=$1 AND state IN ('pending','issued')", [id, actor.id])
        event = 'disabled'
      } else if (action === 'enable') {
        if (before !== 'disabled') throw error(409, 'Only disabled accounts can be reactivated.')
        after = 'approved'
        await db.query("UPDATE users SET account_state='approved',active=true,account_updated_at=now() WHERE id=$1", [id])
        if (!user.password_hash) link = await issueLink(db, id, 'invite', origin)
        event = 'enabled'
      } else if (action === 'activation') {
        if (before !== 'approved' || user.password_hash) throw error(409, 'Account is not awaiting activation.')
        link = await issueLink(db, id, 'invite', origin)
        event = 'activation_issued'
      } else {
        if (before !== 'approved' || !user.password_hash) throw error(409, 'Only active, activated employee accounts can be recovered.')
        link = await issueLink(db, id, 'reset', origin)
        await db.query("UPDATE recovery_requests SET state='cancelled',updated_at=now(),handled_by=$2 WHERE user_id=$1 AND state='issued'", [id, actor.id])
        const request = await db.query("UPDATE recovery_requests SET state='issued',updated_at=now(),handled_by=$2 WHERE user_id=$1 AND state='pending' RETURNING id", [id, actor.id])
        if (!request.rowCount) await db.query("INSERT INTO recovery_requests(user_id,state,handled_by) VALUES ($1,'issued',$2)", [id, actor.id])
        event = 'recovery_issued'
      }
      await audit(db, id, actor.id, event, reason, { before: { accountState: before }, after: { accountState: after } })
      return { message: 'Account action completed.', ...(link ? { link } : {}) }
    })
    res.json(result)
  })

  router.get('/audit', technician, async (req, res) => {
    const limitValue = Number(req.query.limit ?? 50)
    const offsetValue = Number(req.query.offset ?? 0)
    if (!Number.isInteger(limitValue) || limitValue < 1 || limitValue > 100 ||
        !Number.isInteger(offsetValue) || offsetValue < 0 || offsetValue > 1000000) {
      throw error(400, 'Invalid audit report pagination.')
    }
    /** @type {unknown[]} */ const values = []
    /** @type {string[]} */ const where = []
    /**
     * @param {unknown} value
     * @returns {string}
     */
    const add = value => { values.push(value); return '$' + values.length }
    if (req.query.action !== undefined) {
      if (typeof req.query.action !== 'string' || !/^[a-z_]{2,50}$/.test(req.query.action)) throw error(400, 'Invalid audit action filter.')
      where.push('a.action=' + add(req.query.action))
    }
    if (req.query.actorId !== undefined) {
      const actorId = Number(req.query.actorId)
      if (!Number.isSafeInteger(actorId) || actorId < 1) throw error(400, 'Invalid audit actor filter.')
      where.push('a.actor_id=' + add(actorId))
    }
    if (req.query.from !== undefined) {
      const from = Date.parse(String(req.query.from))
      if (!Number.isFinite(from)) throw error(400, 'Invalid audit start date.')
      where.push('a.created_at >= ' + add(new Date(from).toISOString()))
    }
    if (req.query.to !== undefined) {
      const to = Date.parse(String(req.query.to))
      if (!Number.isFinite(to)) throw error(400, 'Invalid audit end date.')
      where.push('a.created_at <= ' + add(new Date(to).toISOString()))
    }
    if (req.query.q !== undefined) {
      if (typeof req.query.q !== 'string' || req.query.q.trim().length > 100) throw error(400, 'Invalid audit search.')
      const term = add('%' + req.query.q.trim() + '%')
      where.push('(actor.name ILIKE ' + term + ' OR actor.email ILIKE ' + term + ' OR target.name ILIKE ' + term + ' OR target.email ILIKE ' + term + ')')
    }
    const filter = where.length ? 'WHERE ' + where.join(' AND ') : ''
    const result = await pool.query(`SELECT a.id::text,a.action,a.reason,a.details,a.created_at AS "createdAt",
      a.actor_id AS "actorId",actor.name AS "actorName",actor.email AS "actorEmail",
      a.user_id AS "targetId",target.name AS "targetName",target.email AS "targetEmail"
      FROM account_activity a
      LEFT JOIN users actor ON actor.id=a.actor_id
      JOIN users target ON target.id=a.user_id
      ${filter}
      ORDER BY a.created_at DESC,a.id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limitValue, offsetValue])
    res.json({ items: result.rows, limit: limitValue, offset: offsetValue })
  })

  router.use('/it-members', administrator)
  router.get('/it-members', async (req, res) => {
    const result = await pool.query(`SELECT id,name,email,role,active,created_at AS "createdAt"
      FROM users WHERE role IN ('technician','administrator') ORDER BY role DESC,name ASC,id ASC`)
    res.json(result.rows)
  })

  router.patch('/it-members/:id/role', limit(20, 15 * 60 * 1000), async (req, res) => {
    const id = accountId(req.params.id)
    const role = req.body.role
    if (role !== 'technician' && role !== 'administrator') throw error(400, 'Choose a valid IT role.')
    const reason = requiredReason(req.body.reason, true)
    const actor = /** @type {Express.User} */ (req.user)
    if (actor.id === id) throw error(409, 'You cannot change your own IT role.')
    const member = await transaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(12732613)')
      const target = /** @type {{ id:number, role:string, active:boolean } | undefined} */ (
        (await db.query("SELECT id,role,active FROM users WHERE id=$1 AND role IN ('technician','administrator') FOR UPDATE", [id])).rows[0]
      )
      if (!target) throw error(404, 'IT member not found.')
      if (target.role === role) throw error(409, 'The IT member already has that role.')
      if (target.role === 'administrator' && target.active && role === 'technician') {
        const count = await db.query("SELECT count(*)::int AS total FROM users WHERE role='administrator' AND active=true")
        if (Number(count.rows[0]?.total) <= 1) throw error(409, 'The last active IT administrator cannot be demoted.')
      }
      await db.query('UPDATE users SET role=$1,account_updated_at=now() WHERE id=$2', [role, id])
      await audit(db, id, actor.id, 'it_role_changed', reason, { before: { role: target.role }, after: { role } })
      return { id, role }
    })
    res.json({ message: 'IT role updated.', member })
  })
  return router
}
module.exports = { accountRoutes }
 + values.length }
    if (req.query.action !== undefined) {
      if (typeof req.query.action !== 'string' || !/^[a-z_]{2,50}$/.test(req.query.action)) throw error(400, 'Invalid audit action filter.')
      where.push('a.action=' + add(req.query.action))
    }
    if (req.query.actorId !== undefined) {
      const actorId = Number(req.query.actorId)
      if (!Number.isSafeInteger(actorId) || actorId < 1) throw error(400, 'Invalid audit actor filter.')
      where.push('a.actor_id=' + add(actorId))
    }
    if (req.query.from !== undefined) {
      const from = Date.parse(String(req.query.from))
      if (!Number.isFinite(from)) throw error(400, 'Invalid audit start date.')
      where.push('a.created_at >= ' + add(new Date(from).toISOString()))
    }
    if (req.query.to !== undefined) {
      const to = Date.parse(String(req.query.to))
      if (!Number.isFinite(to)) throw error(400, 'Invalid audit end date.')
      where.push('a.created_at <= ' + add(new Date(to).toISOString()))
    }
    if (req.query.q !== undefined) {
      if (typeof req.query.q !== 'string' || req.query.q.trim().length > 100) throw error(400, 'Invalid audit search.')
      const term = add('%' + req.query.q.trim() + '%')
      where.push('(actor.name ILIKE ' + term + ' OR actor.email ILIKE ' + term + ' OR target.name ILIKE ' + term + ' OR target.email ILIKE ' + term + ')')
    }
    const filter = where.length ? 'WHERE ' + where.join(' AND ') : ''
    const result = await pool.query(`SELECT a.id::text,a.action,a.reason,a.details,a.created_at AS "createdAt",
      a.actor_id AS "actorId",actor.name AS "actorName",actor.email AS "actorEmail",
      a.user_id AS "targetId",target.name AS "targetName",target.email AS "targetEmail"
      FROM account_activity a
      LEFT JOIN users actor ON actor.id=a.actor_id
      JOIN users target ON target.id=a.user_id
      ${filter}
      ORDER BY a.created_at DESC,a.id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limitValue, offsetValue])
    res.json({ items: result.rows, limit: limitValue, offset: offsetValue })
  })

  router.use('/it-members', administrator)
  router.get('/it-members', async (req, res) => {
    const result = await pool.query(`SELECT id,name,email,role,active,created_at AS "createdAt"
      FROM users WHERE role IN ('technician','administrator') ORDER BY role DESC,name ASC,id ASC`)
    res.json(result.rows)
  })

  router.patch('/it-members/:id/role', limit(20, 15 * 60 * 1000), async (req, res) => {
    const id = accountId(req.params.id)
    const role = req.body.role
    if (role !== 'technician' && role !== 'administrator') throw error(400, 'Choose a valid IT role.')
    const reason = requiredReason(req.body.reason, true)
    const actor = /** @type {Express.User} */ (req.user)
    if (actor.id === id) throw error(409, 'You cannot change your own IT role.')
    const member = await transaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(12732613)')
      const target = /** @type {{ id:number, role:string, active:boolean } | undefined} */ (
        (await db.query("SELECT id,role,active FROM users WHERE id=$1 AND role IN ('technician','administrator') FOR UPDATE", [id])).rows[0]
      )
      if (!target) throw error(404, 'IT member not found.')
      if (target.role === role) throw error(409, 'The IT member already has that role.')
      if (target.role === 'administrator' && target.active && role === 'technician') {
        const count = await db.query("SELECT count(*)::int AS total FROM users WHERE role='administrator' AND active=true")
        if (Number(count.rows[0]?.total) <= 1) throw error(409, 'The last active IT administrator cannot be demoted.')
      }
      await db.query('UPDATE users SET role=$1,account_updated_at=now() WHERE id=$2', [role, id])
      await audit(db, id, actor.id, 'it_role_changed', reason, { before: { role: target.role }, after: { role } })
      return { id, role }
    })
    res.json({ message: 'IT role updated.', member })
  })
  return router
}
module.exports = { accountRoutes }
 + values.length }
    if (req.query.action !== undefined) {
      if (typeof req.query.action !== 'string' || !/^[a-z_]{2,50}$/.test(req.query.action)) throw error(400, 'Invalid audit action filter.')
      where.push('a.action=' + add(req.query.action))
    }
    if (req.query.actorId !== undefined) {
      const actorId = Number(req.query.actorId)
      if (!Number.isSafeInteger(actorId) || actorId < 1) throw error(400, 'Invalid audit actor filter.')
      where.push('a.actor_id=' + add(actorId))
    }
    if (req.query.from !== undefined) {
      const from = Date.parse(String(req.query.from))
      if (!Number.isFinite(from)) throw error(400, 'Invalid audit start date.')
      where.push('a.created_at >= ' + add(new Date(from).toISOString()))
    }
    if (req.query.to !== undefined) {
      const to = Date.parse(String(req.query.to))
      if (!Number.isFinite(to)) throw error(400, 'Invalid audit end date.')
      where.push('a.created_at <= ' + add(new Date(to).toISOString()))
    }
    if (req.query.q !== undefined) {
      if (typeof req.query.q !== 'string' || req.query.q.trim().length > 100) throw error(400, 'Invalid audit search.')
      const term = add('%' + req.query.q.trim() + '%')
      where.push('(actor.name ILIKE ' + term + ' OR actor.email ILIKE ' + term + ' OR target.name ILIKE ' + term + ' OR target.email ILIKE ' + term + ')')
    }
    const filter = where.length ? 'WHERE ' + where.join(' AND ') : ''
    const result = await pool.query(`SELECT a.id::text,a.action,a.reason,a.details,a.created_at AS "createdAt",
      a.actor_id AS "actorId",actor.name AS "actorName",actor.email AS "actorEmail",
      a.user_id AS "targetId",target.name AS "targetName",target.email AS "targetEmail"
      FROM account_activity a
      LEFT JOIN users actor ON actor.id=a.actor_id
      JOIN users target ON target.id=a.user_id
      ${filter}
      ORDER BY a.created_at DESC,a.id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limitValue, offsetValue])
    res.json({ items: result.rows, limit: limitValue, offset: offsetValue })
  })

  router.use('/it-members', administrator)
  router.get('/it-members', async (req, res) => {
    const result = await pool.query(`SELECT id,name,email,role,active,created_at AS "createdAt"
      FROM users WHERE role IN ('technician','administrator') ORDER BY role DESC,name ASC,id ASC`)
    res.json(result.rows)
  })

  router.patch('/it-members/:id/role', limit(20, 15 * 60 * 1000), async (req, res) => {
    const id = accountId(req.params.id)
    const role = req.body.role
    if (role !== 'technician' && role !== 'administrator') throw error(400, 'Choose a valid IT role.')
    const reason = requiredReason(req.body.reason, true)
    const actor = /** @type {Express.User} */ (req.user)
    if (actor.id === id) throw error(409, 'You cannot change your own IT role.')
    const member = await transaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(12732613)')
      const target = /** @type {{ id:number, role:string, active:boolean } | undefined} */ (
        (await db.query("SELECT id,role,active FROM users WHERE id=$1 AND role IN ('technician','administrator') FOR UPDATE", [id])).rows[0]
      )
      if (!target) throw error(404, 'IT member not found.')
      if (target.role === role) throw error(409, 'The IT member already has that role.')
      if (target.role === 'administrator' && target.active && role === 'technician') {
        const count = await db.query("SELECT count(*)::int AS total FROM users WHERE role='administrator' AND active=true")
        if (Number(count.rows[0]?.total) <= 1) throw error(409, 'The last active IT administrator cannot be demoted.')
      }
      await db.query('UPDATE users SET role=$1,account_updated_at=now() WHERE id=$2', [role, id])
      await audit(db, id, actor.id, 'it_role_changed', reason, { before: { role: target.role }, after: { role } })
      return { id, role }
    })
    res.json({ message: 'IT role updated.', member })
  })
  return router
}
module.exports = { accountRoutes }
 + values.length }
    if (req.query.action !== undefined) {
      if (typeof req.query.action !== 'string' || !/^[a-z_]{2,50}$/.test(req.query.action)) throw error(400, 'Invalid audit action filter.')
      where.push('a.action=' + add(req.query.action))
    }
    if (req.query.actorId !== undefined) {
      const actorId = Number(req.query.actorId)
      if (!Number.isSafeInteger(actorId) || actorId < 1) throw error(400, 'Invalid audit actor filter.')
      where.push('a.actor_id=' + add(actorId))
    }
    if (req.query.from !== undefined) {
      const from = Date.parse(String(req.query.from))
      if (!Number.isFinite(from)) throw error(400, 'Invalid audit start date.')
      where.push('a.created_at >= ' + add(new Date(from).toISOString()))
    }
    if (req.query.to !== undefined) {
      const to = Date.parse(String(req.query.to))
      if (!Number.isFinite(to)) throw error(400, 'Invalid audit end date.')
      where.push('a.created_at <= ' + add(new Date(to).toISOString()))
    }
    if (req.query.q !== undefined) {
      if (typeof req.query.q !== 'string' || req.query.q.trim().length > 100) throw error(400, 'Invalid audit search.')
      const term = add('%' + req.query.q.trim() + '%')
      where.push('(actor.name ILIKE ' + term + ' OR actor.email ILIKE ' + term + ' OR target.name ILIKE ' + term + ' OR target.email ILIKE ' + term + ')')
    }
    const filter = where.length ? 'WHERE ' + where.join(' AND ') : ''
    const result = await pool.query(`SELECT a.id::text,a.action,a.reason,a.details,a.created_at AS "createdAt",
      a.actor_id AS "actorId",actor.name AS "actorName",actor.email AS "actorEmail",
      a.user_id AS "targetId",target.name AS "targetName",target.email AS "targetEmail"
      FROM account_activity a
      LEFT JOIN users actor ON actor.id=a.actor_id
      JOIN users target ON target.id=a.user_id
      ${filter}
      ORDER BY a.created_at DESC,a.id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limitValue, offsetValue])
    res.json({ items: result.rows, limit: limitValue, offset: offsetValue })
  })

  router.use('/it-members', administrator)
  router.get('/it-members', async (req, res) => {
    const result = await pool.query(`SELECT id,name,email,role,active,created_at AS "createdAt"
      FROM users WHERE role IN ('technician','administrator') ORDER BY role DESC,name ASC,id ASC`)
    res.json(result.rows)
  })

  router.patch('/it-members/:id/role', limit(20, 15 * 60 * 1000), async (req, res) => {
    const id = accountId(req.params.id)
    const role = req.body.role
    if (role !== 'technician' && role !== 'administrator') throw error(400, 'Choose a valid IT role.')
    const reason = requiredReason(req.body.reason, true)
    const actor = /** @type {Express.User} */ (req.user)
    if (actor.id === id) throw error(409, 'You cannot change your own IT role.')
    const member = await transaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(12732613)')
      const target = /** @type {{ id:number, role:string, active:boolean } | undefined} */ (
        (await db.query("SELECT id,role,active FROM users WHERE id=$1 AND role IN ('technician','administrator') FOR UPDATE", [id])).rows[0]
      )
      if (!target) throw error(404, 'IT member not found.')
      if (target.role === role) throw error(409, 'The IT member already has that role.')
      if (target.role === 'administrator' && target.active && role === 'technician') {
        const count = await db.query("SELECT count(*)::int AS total FROM users WHERE role='administrator' AND active=true")
        if (Number(count.rows[0]?.total) <= 1) throw error(409, 'The last active IT administrator cannot be demoted.')
      }
      await db.query('UPDATE users SET role=$1,account_updated_at=now() WHERE id=$2', [role, id])
      await audit(db, id, actor.id, 'it_role_changed', reason, { before: { role: target.role }, after: { role } })
      return { id, role }
    })
    res.json({ message: 'IT role updated.', member })
  })
  return router
}
module.exports = { accountRoutes }
