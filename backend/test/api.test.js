const {test,before,after}=require('node:test')
const assert=require('node:assert/strict')
const { PGlite }=require('@electric-sql/pglite')
const {createApp}=require('../src/server')
const {migrate}=require('../src/db')
const {Pool}=require('pg')
const {hashPassword,token,hashToken}=require('../src/security')
const origin='https://localhost:5173'
const rateLimitSecret='test-only-rate-limit-secret-with-at-least-32-bytes'
let db,server,url,fixturePool,employee,tech,admin,other,employeeId,techId,adminId,otherId,ticket,notices
const emails=[]
function poolAdapter(pglite) {
  const query=async(sql,params=[])=>{
    if(sql.startsWith('SELECT pg_advisory_xact_lock')) return {rows:[],rowCount:1}
    if(!params.length&&(sql.includes('CREATE TABLE users (')||sql.startsWith('ALTER TABLE users ADD COLUMN account_state')||sql.startsWith('ALTER TABLE users DROP CONSTRAINT users_role_check')||sql.startsWith('CREATE FUNCTION protect_last_active_administrator'))) {await pglite.exec(sql);return {rows:[],rowCount:0}}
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
async function login(email) {
  const r=await api('/auth/login',{method:'POST',body:{email,password}})
  assert.equal(r.status,200)
  const setCookie=r.headers.get('set-cookie')
  assert.match(setCookie,/^__Host-hd_session=/)
  assert.match(setCookie,/; Max-Age=28800(?:;|$)/)
  assert.match(setCookie,/; Path=\/(?:;|$)/)
  assert.match(setCookie,/; HttpOnly(?:;|$)/)
  assert.match(setCookie,/; Secure(?:;|$)/)
  assert.match(setCookie,/; SameSite=Lax(?:;|$)/)
  assert.doesNotMatch(setCookie,/; Domain=/i)
  return {user:r.data,cookie:setCookie.split(';')[0]}
}
before(async()=>{
  const testDatabase=process.env.TEST_DATABASE_URL
  db=testDatabase?new Pool({connectionString:testDatabase}):new PGlite()
  const pool=testDatabase?db:poolAdapter(db)
  fixturePool=pool
  await migrate(pool)
  await migrate(pool)
  const hash=await hashPassword(password)
  const ids=[]
  for(const [name,email,role] of [['Test Employee','employee@example.test','employee'],['Test Technician','tech@example.test','technician'],['Test Administrator','admin@example.test','administrator'],['Other Employee','other@example.test','employee']]){
    const r=await pool.query('INSERT INTO users(name,email,role,password_hash) VALUES ($1,$2,$3,$4) RETURNING id',[name,email,role,hash]);ids.push(r.rows[0].id)
  }
  ;[employeeId,techId,adminId,otherId]=ids
  const app=createApp(pool,{origin,secure:true,mail:async(...args)=>{emails.push(args)},rateLimitSecret})
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve))
  url='http://127.0.0.1:'+server.address().port
  ;({cookie:employee}=await login('employee@example.test'))
  ;({cookie:tech}=await login('tech@example.test'))
  ;({cookie:admin}=await login('admin@example.test'))
  ;({cookie:other}=await login('other@example.test'))
})
after(async()=>{if(server)await new Promise(resolve=>server.close(resolve));if(db){if(process.env.TEST_DATABASE_URL)await db.end();else await db.close()}})
test('login rate limits isolate identities behind the same office IP',async()=>{
  for(let attempt=0;attempt<10;attempt++){
    assert.equal((await api('/auth/login',{method:'POST',body:{email:'unknown-throttle@example.test',password:'incorrect-passphrase'}})).status,401)
  }
  assert.equal((await api('/auth/login',{method:'POST',body:{email:'unknown-throttle@example.test',password:'incorrect-passphrase'}})).status,429)
  assert.equal((await api('/auth/login',{method:'POST',body:{email:'tech@example.test',password}})).status,200)
})

test('sessions expire after the configured eight-hour lifetime',async()=>{
  const email='expired-session@example.test'
  await db.query("INSERT INTO users(name,email,role,password_hash) VALUES ('Expired Session User',$1,'employee',$2)",[email,await hashPassword(password)])
  const signedIn=await login(email)
  const raw=signedIn.cookie.slice(signedIn.cookie.indexOf('=')+1)
  await db.query('UPDATE sessions SET expires_at=now()-interval \'1 second\' WHERE token_hash=$1',[hashToken(raw)])
  assert.equal((await api('/auth/me',{cookie:signedIn.cookie})).status,401)
})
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

test('public employee registration cannot grant privileges; IT approval and activation are required',async()=>{
  await new Promise(resolve=>server.close(resolve))
  server=createApp(fixturePool,{origin,secure:true,mail:null,rateLimitSecret}).listen(0,'127.0.0.1')
  await new Promise(resolve=>server.once('listening',resolve));url='http://127.0.0.1:'+server.address().port
  const email='new-employee@example.test', name='New Test Employee'
  const request={name,email,role:'technician',password}
  const first=await api('/auth/register',{method:'POST',body:request})
  const duplicate=await api('/auth/register',{method:'POST',body:{...request,name:'Duplicate'}})
  assert.equal(first.status,202);assert.deepEqual(duplicate.data,first.data)
  assert.equal((await api('/auth/login',{method:'POST',body:{email,password}})).status,401)
  assert.equal((await api('/accounts',{cookie:other})).status,403)
  assert.equal((await api('/accounts',{cookie:tech})).status,403)
  assert.equal((await api('/audit',{cookie:tech})).status,403)
  const found=(await api('/accounts',{cookie:admin})).data.find(a=>a.email===email)
  assert.equal(found.status,'pending');assert.equal(found.activated,false);assert.equal(found.name,name);assert.equal(found.password_hash,undefined)
  const act='/accounts/'+found.id+'/action'
  assert.equal((await api(act,{method:'POST',cookie:other,body:{action:'approve',identityVerified:true}})).status,403)
  assert.equal((await api(act,{method:'POST',cookie:admin,body:{action:'approve',identityVerified:false}})).status,400)
  assert.equal((await api('/accounts/'+employeeId+'/action',{method:'POST',cookie:tech,body:{action:'disable',reason:'Technician privilege boundary'}})).status,403)
  assert.equal((await api('/accounts/'+otherId+'/action',{method:'POST',cookie:other,body:{action:'disable',reason:'Self-disable attempt'}})).status,403)
  assert.equal((await api('/accounts/'+employeeId+'/action',{method:'POST',cookie:admin,body:{action:'disable'}})).status,400)
  const approved=await api(act,{method:'POST',cookie:admin,body:{action:'approve',identityVerified:true}})
  assert.equal(approved.status,200,JSON.stringify(approved.data));assert.ok(approved.data.link.url.includes('/activate#token='))
  assert.equal((await api('/auth/login',{method:'POST',body:{email,password}})).status,401)
  const raw=new URLSearchParams(new URL(approved.data.link.url).hash.slice(1)).get('token')
  assert.equal((await api('/auth/activate',{method:'POST',body:{token:raw,password}})).status,200)
  assert.equal((await api('/auth/activate',{method:'POST',body:{token:raw,password}})).status,400)
  const account=await login(email);assert.equal(account.user.role,'employee')
  assert.equal((await api(act,{method:'POST',cookie:admin,body:{action:'disable',reason:'Employee left the organisation'}})).status,200)
  assert.equal((await api('/auth/me',{cookie:account.cookie})).status,401)
  assert.equal((await api('/auth/login',{method:'POST',body:{email,password}})).status,401)
  assert.equal((await api(act,{method:'POST',cookie:admin,body:{action:'enable',identityVerified:true,reason:'Employee return approved'}})).status,200)
  assert.equal((await login(email)).user.role,'employee')
  const events=(await api('/accounts/'+found.id+'/activity',{cookie:admin})).data.map(a=>a.action)
  for(const action of ['registered','approved','activated','disabled','enabled'])assert.ok(events.includes(action))
})
test('rejected account remains inaccessible; duplicate requests do not reopen it',async()=>{
  const email='rejected@example.test'
  assert.equal((await api('/auth/register',{method:'POST',body:{name:'Rejected employee',email}})).status,202)
  const account=(await api('/accounts',{cookie:admin})).data.find(a=>a.email===email)
  assert.equal((await api('/accounts/'+account.id+'/action',{method:'POST',cookie:admin,body:{action:'reject',reason:'Request could not be verified'}})).status,200)
  assert.equal((await api('/auth/register',{method:'POST',body:{name:'Try again',email}})).status,202)
  assert.equal((await api('/accounts',{cookie:admin})).data.find(a=>a.id===account.id).status,'rejected')
  assert.equal((await api('/auth/login',{method:'POST',body:{email,password}})).status,401)
  assert.equal((await api('/accounts/'+account.id+'/action',{method:'POST',cookie:admin,body:{action:'reconsider',identityVerified:true,reason:'Employee supplied the missing verification'}})).status,200)
  assert.equal((await api('/accounts',{cookie:admin})).data.find(a=>a.id===account.id).status,'pending')
})
test('manual IT recovery creates a persistent request without email and revokes sessions',async()=>{
  const prior=url
  const app=createApp(fixturePool,{origin,secure:true,mail:null,rateLimitSecret})
  const manual=app.listen(0,'127.0.0.1')
  await new Promise(resolve=>manual.once('listening',resolve))
  url='http://127.0.0.1:'+manual.address().port
  try{
    const email='new-employee@example.test'
    const signedIn=await login(email)
    const submitted=await api('/auth/forgot-password',{method:'POST',body:{email}})
    const missing=await api('/auth/forgot-password',{method:'POST',body:{email:'missing@example.test'}})
    assert.equal(submitted.status,202);assert.deepEqual(submitted.data,missing.data)
    assert.equal((await api('/auth/forgot-password',{method:'POST',body:{email}})).status,202)
    const target=(await api('/accounts',{cookie:admin})).data.find(a=>a.email===email)
    assert.ok(target.recoveryRequestedAt)
    const action='/accounts/'+target.id+'/action'
    assert.equal((await api(action,{method:'POST',cookie:admin,body:{action:'recovery',identityVerified:false}})).status,400)
    const reset=await api(action,{method:'POST',cookie:admin,body:{action:'recovery',identityVerified:true}})
    assert.equal(reset.status,200);assert.ok(reset.data.link.url.includes('/reset-password#token='))
    const raw=new URLSearchParams(new URL(reset.data.link.url).hash.slice(1)).get('token')
    const nextPassword='new-employee-password-123'
    assert.equal((await api('/auth/reset-password',{method:'POST',body:{token:raw,password:nextPassword}})).status,200)
    assert.equal((await api('/auth/reset-password',{method:'POST',body:{token:raw,password:nextPassword}})).status,400)
    assert.equal((await api('/auth/me',{cookie:signedIn.cookie})).status,401)
    assert.equal((await api('/accounts',{cookie:admin})).data.find(a=>a.id===target.id).recoveryRequestedAt,null)
    const loginNew=await api('/auth/login',{method:'POST',body:{email,password:nextPassword}})
    assert.equal(loginNew.status,200)
    const cookie=loginNew.headers.get('set-cookie').split(';')[0]
    const change={currentPassword:nextPassword,password:'changed-password-123'}
    assert.equal((await api('/auth/change-password',{method:'POST',cookie,body:{...change,currentPassword:'wrong'}})).status,400)
    assert.equal((await api('/auth/change-password',{method:'POST',cookie,body:change})).status,200)
    assert.equal((await api('/auth/me',{cookie})).status,401)
    assert.equal((await api('/auth/login',{method:'POST',body:{email,password:change.password}})).status,200)
  }finally{url=prior;await new Promise(resolve=>manual.close(resolve))}
})

test('administrator RBAC, self-protection, last-admin guard and immutable audit reporting',async()=>{
  assert.equal((await api('/tickets',{cookie:admin})).status,200)
  assert.equal((await api('/tickets/'+ticket.id,{cookie:admin})).status,200)
  assert.ok((await api('/technicians',{cookie:admin})).data.some(member=>member.id===adminId&&member.role==='administrator'))
  assert.equal((await api('/it-members',{cookie:tech})).status,403)
  assert.equal((await api('/accounts',{cookie:tech})).status,403)
  assert.equal((await api('/audit',{cookie:tech})).status,403)
  assert.equal((await api('/it-members',{cookie:other})).status,403)
  assert.equal((await api('/it-members',{cookie:admin})).status,200)
  assert.equal((await api('/it-members/'+adminId+'/role',{method:'PATCH',cookie:admin,body:{role:'technician',reason:'Self demotion attempt'}})).status,409)
  assert.equal((await api('/it-members/'+techId+'/role',{method:'PATCH',cookie:tech,body:{role:'administrator',reason:'Privilege escalation attempt'}})).status,403)
  const promoted=await api('/it-members/'+techId+'/role',{method:'PATCH',cookie:admin,body:{role:'administrator',reason:'Designated backup administrator'}})
  assert.equal(promoted.status,200,JSON.stringify(promoted.data))
  assert.equal(promoted.data.member.role,'administrator')
  assert.equal((await api('/auth/me',{cookie:tech})).status,401)
  const report=await api('/audit?limit=20&q=Test',{cookie:admin})
  assert.equal(report.status,200)
  assert.ok(report.data.items.some(item=>item.action==='it_role_changed'&&item.actorEmail==='admin@example.test'&&item.targetEmail==='tech@example.test'))
  assert.equal((await api('/accounts/'+adminId+'/action',{method:'POST',cookie:admin,body:{action:'disable',reason:'Self disable attempt'}})).status,409)
  const demoted=await api('/it-members/'+techId+'/role',{method:'PATCH',cookie:admin,body:{role:'technician',reason:'Backup role assignment complete'}})
  assert.equal(demoted.status,200)
  await assert.rejects(db.query("UPDATE users SET role='technician' WHERE id=$1",[adminId]),/last active administrator/)
  const auditRow=(await db.query('SELECT id FROM account_activity ORDER BY id LIMIT 1')).rows[0]
  await assert.rejects(db.query("UPDATE account_activity SET reason='tampered' WHERE id=$1",[auditRow.id]),/immutable/)
  await assert.rejects(db.query('DELETE FROM account_activity WHERE id=$1',[auditRow.id]),/immutable/)
})
test('local development uses an unprefixed session cookie without Secure', async () => {
  const email = 'local-cookie@example.test'
  await fixturePool.query(
    'INSERT INTO users(name,email,role,password_hash) VALUES ($1,$2,$3,$4)',
    ['Local Cookie User', email, 'employee', await hashPassword(password)]
  )

  const app = createApp(fixturePool, {
    origin,
    secure: false,
    mail: null,
    rateLimitSecret
  })

  const localServer = app.listen(0, '127.0.0.1')
  await new Promise(resolve => localServer.once('listening', resolve))

  try {
    const localUrl = `http://127.0.0.1:${localServer.address().port}`
    const response = await fetch(`${localUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        Origin: origin,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ email, password })
    })

    assert.equal(response.status, 200)

    const setCookie = response.headers.get('set-cookie')

    assert.match(setCookie, /^hd_session=/)
    assert.doesNotMatch(setCookie, /; Secure(?:;|$)/)
    assert.match(setCookie, /; HttpOnly(?:;|$)/)
    assert.match(setCookie, /; SameSite=Lax(?:;|$)/)
    assert.match(setCookie, /; Path=\/(?:;|$)/)
    assert.doesNotMatch(setCookie, /; Domain=/i)
  } finally {
    await new Promise((resolve, reject) => {
      localServer.close(error => error ? reject(error) : resolve())
    })
  }
})
