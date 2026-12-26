const {test,before,after}=require('node:test')
const assert=require('node:assert/strict')
const { PGlite }=require('@electric-sql/pglite')
const {createApp}=require('../src/server')
const {migrate}=require('../src/db')
const {Pool}=require('pg')
const {hashPassword,token,hashToken}=require('../src/security')
const origin='http://localhost:5173'
let db,server,url,employee,tech,other,employeeId,techId,otherId,ticket,notices
const emails=[]
function poolAdapter(pglite) {
  const query=async(sql,params=[])=>{
    if(sql.startsWith('SELECT pg_advisory_xact_lock')) return {rows:[],rowCount:1}
    if(!params.length&&sql.includes('CREATE TABLE users (')) {await pglite.exec(sql);return {rows:[],rowCount:0}}
    const result=await pglite.query(sql,params)
    return {rows:result.rows,rowCount:result.rows.length || result.affectedRows || 0}
  }
  return {query, connect:async()=>({query,release(){}})}
}
async function api(path,{method='GET',body,cookie,requestOrigin=origin}={}) {
  const headers={Origin:requestOrigin,...(cookie?{Cookie:cookie}:{})}
  if(body&&!(body instanceof FormData)){headers['Content-Type']='application/json';body=JSON.stringify(body)}
  const r=await fetch(url+'/api'+path,{method,headers,body})
  return {status:r.status,headers:r.headers,data:r.status===204?null: r.headers.get('content-type')?.includes('application/json')?await r.json():Buffer.from(await r.arrayBuffer())}
}
const password='test-Only-Passphrase-123'
async function login(email) {const r=await api('/auth/login',{method:'POST',body:{email,password}});assert.equal(r.status,200);return {user:r.data,cookie:r.headers.get('set-cookie').split(';')[0]}}
before(async()=>{
  const testDatabase=process.env.TEST_DATABASE_URL
  db=testDatabase?new Pool({connectionString:testDatabase}):new PGlite()
  const pool=testDatabase?db:poolAdapter(db)
  await migrate(pool)
  await migrate(pool)
  const hash=await hashPassword(password)
  const ids=[]
  for(const [name,email,role] of [['Test Employee','employee@example.test','employee'],['Test Technician','tech@example.test','technician'],['Other Employee','other@example.test','employee']]){
    const r=await pool.query('INSERT INTO users(name,email,role,password_hash) VALUES ($1,$2,$3,$4) RETURNING id',[name,email,role,hash]);ids.push(r.rows[0].id)
  }
  ;[employeeId,techId,otherId]=ids
  const app=createApp(pool,{origin,mail:async(...args)=>{emails.push(args)}})
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve))
  url='http://127.0.0.1:'+server.address().port
  ;({cookie:employee}=await login('employee@example.test'))
  ;({cookie:tech}=await login('tech@example.test'))
  ;({cookie:other}=await login('other@example.test'))
})
after(async()=>{if(server)await new Promise(resolve=>server.close(resolve));if(db){if(process.env.TEST_DATABASE_URL)await db.end();else await db.close()}})
test('session identity is server-assigned and cross-origin writes are blocked',async()=>{
  assert.equal((await api('/auth/me')).status,401)
  const r=await api('/auth/me',{cookie:employee});assert.equal(r.data.role,'employee');assert.equal(r.data.id,employeeId);assert.equal(r.data.password_hash,undefined)
  const x=await api('/auth/login',{method:'POST',body:{email:'employee@example.test',password},requestOrigin:'https://foreign.example'});assert.equal(x.status,403)
  assert.equal((await api('/auth/login',{method:'POST',body:{email:'employee@example.test',password:'incorrect'}})).status,401)
  assert.equal((await api('/technicians',{cookie:employee})).status,403)
})
test('employee-only creation, image validation and ticket ownership',async()=>{
  assert.equal((await api('/tickets',{method:'POST',cookie:tech,body:{title:'Not allowed'}})).status,403)
  const form=new FormData()
  for(const [k,v] of Object.entries({title:'Admin TV loses camera feed',description:'CCTV feed is not displaying.',category:'CCTV',deviceType:'TV / monitor',location:'Admin room'}))form.append(k,v)
  form.append('files',new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQioAAAAASUVORK5CYII=','base64')],{type:'image/png'}),'test.png')
  const r=await api('/tickets',{method:'POST',cookie:employee,body:form});assert.equal(r.status,201,JSON.stringify(r.data));ticket=r.data;assert.equal(ticket.reporter.id,employeeId);assert.equal(ticket.status,'open');assert.equal(ticket.attachments.length,1)
  const attachment=ticket.attachments[0].url.replace('/api','')
  assert.equal((await api(attachment,{cookie:other})).status,404)
  assert.equal((await api(attachment,{cookie:tech})).status,200)
  assert.equal((await api('/tickets/'+ticket.id,{cookie:other})).status,404)
  assert.equal((await api('/tickets',{cookie:other})).data.length,0)
  assert.equal((await api('/tickets',{cookie:tech})).data.length,1)
  const bad=new FormData()
  for(const [k,v] of Object.entries({title:'Invalid file',description:'Invalid file test',category:'Hardware',deviceType:'MacBook',location:''}))bad.append(k,v)
  bad.append('files',new Blob(['not an image'],{type:'image/png'}),'invalid.png')
  assert.equal((await api('/tickets',{method:'POST',cookie:employee,body:bad})).status,400)
})
test('technician assignment, updates, resolution, notification privacy and idempotent save',async()=>{
  const path='/tickets/'+ticket.id
  assert.equal((await api(path,{method:'PATCH',cookie:employee,body:{status:'resolved'}})).status,403)
  const update=(body)=>api(path,{method:'PATCH',cookie:tech,body:{priority:'high',...body}})
  assert.equal((await update({status:'in_progress',assignedToId:null,resolution:''})).status,400)
  assert.equal((await update({status:'in_progress',assignedToId:otherId,resolution:''})).status,400)
  assert.equal((await update({status:'in_progress',assignedToId:techId,resolution:''})).status,200)
  assert.equal((await api(path+'/comments',{method:'POST',cookie:other,body:{message:'Not mine'}})).status,404)
  assert.equal((await api(path+'/comments',{method:'POST',cookie:tech,body:{message:'Checked display input.'}})).status,201)
  assert.equal((await update({status:'resolved',assignedToId:techId,resolution:''})).status,400)
  const resolution={status:'resolved',assignedToId:techId,resolution:'Restored camera display.'}
  assert.equal((await update(resolution)).status,200)
  assert.equal((await update(resolution)).status,200)
  const completed=await api(path,{cookie:employee});assert.equal(completed.data.resolution,resolution.resolution);assert.equal(completed.data.comments.length,1)
  notices=(await api('/notifications',{cookie:employee})).data;assert.equal(notices.filter(n=>n.title==='Ticket resolved').length,1)
  const notice=notices.find(n=>n.title==='Ticket resolved')
  assert.equal((await api('/notifications/'+notice.id+'/read',{method:'PATCH',cookie:other})).status,404)
  assert.equal((await api('/notifications/'+notice.id+'/read',{method:'PATCH',cookie:employee})).status,204)
  assert.ok((await api('/notifications',{cookie:employee})).data.find(n=>n.id===notice.id).readAt)
})
test('invite-only activation, reset link is single-use, prior session revoked, logout',async()=>{
  const inv=token()
  const r=await db.query("INSERT INTO users(name,email,role) VALUES ('New Pilot User','invite@example.test','employee') RETURNING id")
  await db.query("INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,'invite',now()+interval '1 hour')",[hashToken(inv),r.rows[0].id])
  assert.equal((await api('/auth/login',{method:'POST',body:{email:'invite@example.test',password}})).status,401)
  assert.equal((await api('/auth/activate',{method:'POST',body:{token:inv,password}})).status,200)
  assert.equal((await api('/auth/activate',{method:'POST',body:{token:inv,password}})).status,400)
  const invited=await login('invite@example.test')
  assert.equal(invited.user.role,'employee')
  const forgot=await api('/auth/forgot-password',{method:'POST',body:{email:'employee@example.test'}});assert.equal(forgot.status,202)
  await new Promise(resolve=>setTimeout(resolve,50))
  const mail=emails.find(e=>e[0]==='employee@example.test');assert.ok(mail)
  const resetToken=mail[2].match(/#token=([A-Za-z0-9_-]+)/)[1]
  const reset={token:resetToken,password:'new-test-passphrase-2026'}
  assert.equal((await api('/auth/reset-password',{method:'POST',body:reset})).status,200)
  assert.equal((await api('/auth/reset-password',{method:'POST',body:reset})).status,400)
  assert.equal((await api('/auth/me',{cookie:employee})).status,401)
  assert.equal((await api('/auth/logout',{method:'POST',cookie:invited.cookie})).status,204)
  assert.equal((await api('/auth/me',{cookie:invited.cookie})).status,401)
})
