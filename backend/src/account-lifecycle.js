const {token,hashToken}=require('./security')
async function audit(db, userId, actorId, action) {
  await db.query('INSERT INTO account_activity(user_id,actor_id,action) VALUES ($1,$2,$3)',[userId,actorId,action])
}
async function issueLink(db,userId,purpose,origin) {
  const raw=token()
  const expiry=purpose==='invite'?'24 hours':'30 minutes'
  await db.query('DELETE FROM account_tokens WHERE user_id=$1 AND purpose=$2',[userId,purpose])
  const result=await db.query("INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,$3,now()+$4::interval) RETURNING expires_at",[hashToken(raw),userId,purpose,expiry])
  const url=new URL(purpose==='invite'?'/activate':'/reset-password',origin)
  url.hash='token='+raw
  return {url:url.href,expiresAt:result.rows[0].expires_at}
}
module.exports={audit,issueLink}
