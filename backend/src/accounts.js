const express=require('express')
const {transaction}=require('./db')
const {error,limit}=require('./auth')
const {audit,issueLink}=require('./account-lifecycle')

const technician=(req,res,next)=>req.user.role==='technician'?next():next(error(403,'Technician account management is required.'))
function accountId(value) {
  const id=Number(value)
  if(!Number.isSafeInteger(id)||id<1||id>2147483647)throw error(404,'Employee account not found.')
  return id
}
function accountRoutes(pool,{origin}) {
  const router=express.Router()
  router.use('/accounts',technician)
  router.get('/accounts',async(req,res)=>{
    const result=await pool.query(`SELECT u.id,u.name,u.email,u.account_state AS "status",u.password_hash IS NOT NULL AS activated,u.created_at AS "createdAt",u.account_updated_at AS "updatedAt",
      (SELECT max(r.created_at) FROM recovery_requests r WHERE r.user_id=u.id AND r.state='pending') AS "recoveryRequestedAt"
      FROM users u WHERE u.role='employee' ORDER BY CASE WHEN u.account_state='pending' THEN 0 ELSE 1 END,u.account_updated_at DESC,u.id DESC`)
    res.json(result.rows)
  })
  router.get('/accounts/:id/activity',async(req,res)=>{
    const id=accountId(req.params.id)
    if(!(await pool.query("SELECT id FROM users WHERE id=$1 AND role='employee'",[id])).rowCount)throw error(404,'Employee account not found.')
    res.json((await pool.query(`SELECT a.id::text,a.action,a.created_at AS "createdAt",u.name AS "actorName" FROM account_activity a LEFT JOIN users u ON u.id=a.actor_id WHERE a.user_id=$1 ORDER BY a.created_at DESC,a.id DESC LIMIT 50`,[id])).rows)
  })
  router.post('/accounts/:id/action',limit(50,15*60*1000),async(req,res)=>{
    const id=accountId(req.params.id)
    const {action,identityVerified}=req.body
    const allowed=['approve','reject','disable','enable','activation','recovery','reconsider']
    if(!allowed.includes(action))throw error(400,'Choose a valid account action.')
    // Release of an invitation/reset link requires an explicit identity check.
    if(['approve','activation','recovery','enable','reconsider'].includes(action)&&identityVerified!==true)throw error(400,'Verify the employee’s identity before continuing.')
    const result=await transaction(pool,async db=>{
      const user=(await db.query("SELECT id,account_state,active,password_hash FROM users WHERE id=$1 AND role='employee' FOR UPDATE",[id])).rows[0]
      if(!user)throw error(404,'Employee account not found.')
      const state=user.account_state
      let link=null
      let event
      if(action==='approve'){
        if(state!=='pending')throw error(409,'This request is no longer pending.')
        await db.query("UPDATE users SET account_state='approved',active=true,account_updated_at=now() WHERE id=$1",[id])
        link=await issueLink(db,id,'invite',origin)
        event='approved'
      }else if(action==='reject'){
        if(state!=='pending')throw error(409,'Only pending requests can be rejected.')
        await db.query("UPDATE users SET account_state='rejected',active=false,account_updated_at=now() WHERE id=$1",[id])
        event='rejected'
      }else if(action==='reconsider'){
        if(state!=='rejected')throw error(409,'Only rejected requests can be reconsidered.')
        await db.query("UPDATE users SET account_state='pending',active=false,account_updated_at=now() WHERE id=$1",[id])
        event='reopened'
      }else if(action==='disable'){
        if(state!=='approved')throw error(409,'Only approved accounts can be disabled.')
        await db.query("UPDATE users SET account_state='disabled',active=false,account_updated_at=now() WHERE id=$1",[id])
        await db.query('DELETE FROM sessions WHERE user_id=$1',[id])
        await db.query('DELETE FROM account_tokens WHERE user_id=$1',[id])
        await db.query("UPDATE recovery_requests SET state='cancelled',updated_at=now(),handled_by=$2 WHERE user_id=$1 AND state IN ('pending','issued')",[id,req.user.id])
        event='disabled'
      }else if(action==='enable'){
        if(state!=='disabled')throw error(409,'Only disabled accounts can be reactivated.')
        await db.query("UPDATE users SET account_state='approved',active=true,account_updated_at=now() WHERE id=$1",[id])
        if(!user.password_hash)link=await issueLink(db,id,'invite',origin)
        event='enabled'
      }else if(action==='activation'){
        if(state!=='approved'||user.password_hash)throw error(409,'Account is not awaiting activation.')
        link=await issueLink(db,id,'invite',origin)
        event='activation_issued'
      }else{
        if(state!=='approved'||!user.password_hash)throw error(409,'Only active, activated employee accounts can be recovered.')
        link=await issueLink(db,id,'reset',origin)
        await db.query("UPDATE recovery_requests SET state='cancelled',updated_at=now(),handled_by=$2 WHERE user_id=$1 AND state='issued'",[id,req.user.id])
        const request=await db.query("UPDATE recovery_requests SET state='issued',updated_at=now(),handled_by=$2 WHERE user_id=$1 AND state='pending' RETURNING id",[id,req.user.id])
        if(!request.rowCount)await db.query("INSERT INTO recovery_requests(user_id,state,handled_by) VALUES ($1,'issued',$2)",[id,req.user.id])
        event='recovery_issued'
      }
      await audit(db,id,req.user.id,event)
      return {message:'Account action completed.',...(link?{link}:{} )}
    })
    res.json(result)
  })
  return router
}
module.exports={accountRoutes}
