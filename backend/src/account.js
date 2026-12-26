require('dotenv').config()
const {createPool,transaction}=require('./db')
const {validEmail,token,hashToken}=require('./security')
async function main(){
  const [action,rawEmail]=process.argv.slice(2)
  const email=rawEmail?.trim().toLowerCase()
  if(!['disable','enable','recover'].includes(action)||!validEmail(email)) throw new Error('Usage: npm run account -- disable|enable|recover email@example.com')
  const pool=createPool()
  try {
    const raw=action==='recover'?token():null
    if(raw&&!process.env.APP_ORIGIN)throw new Error('APP_ORIGIN is required.')
    await transaction(pool,async db=>{
      const user=(await db.query('SELECT id,active,password_hash FROM users WHERE email=$1 FOR UPDATE',[email])).rows[0]
      if(!user)throw new Error('Account not found.')
      if(action==='recover'){
        if(!user.active||!user.password_hash)throw new Error('Account is disabled or not activated.')
        await db.query("DELETE FROM account_tokens WHERE user_id=$1 AND purpose='reset'",[user.id])
        await db.query("INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,'reset',now()+interval '30 minutes')",[hashToken(raw),user.id])
      }else{
        await db.query('UPDATE users SET active=$1 WHERE id=$2',[action==='enable',user.id])
        await db.query('DELETE FROM sessions WHERE user_id=$1',[user.id])
        await db.query('DELETE FROM account_tokens WHERE user_id=$1',[user.id])
      }
    })
    if(raw){const url=new URL('/reset-password',process.env.APP_ORIGIN);url.hash='token='+raw;console.log('Verify the user’s identity, then share this single-use link privately (expires in 30 minutes):\n'+url.href)}
    else console.log('Account '+(action==='disable'?'disabled':'enabled')+'. Sessions and outstanding links revoked.')
  }finally{await pool.end()}
}
main().catch(e=>{console.error(e.message.startsWith('Usage:')||e.message.startsWith('Account ')?e.message:'Operation failed. Check the database and server configuration.');process.exitCode=1})
