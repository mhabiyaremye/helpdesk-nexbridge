const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createApp}=require('../src/server')
const rateLimitSecret='test-only-rate-limit-secret-with-at-least-32-bytes'

const pool={
  query:async()=>({rows:[],rowCount:1})
}

async function withServer(app,run) {
  const server=app.listen(0,'127.0.0.1')
  await new Promise(resolve=>server.once('listening',resolve))
  try {
    const address=server.address()
    assert.ok(address && typeof address!=='string')
    await run('http://127.0.0.1:'+address.port)
  } finally {
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()))
  }
}

test('health endpoint reports readiness with security and no-store headers',async()=>{
  const app=createApp(pool,{origin:'http://localhost:5173',rateLimitSecret})
  await withServer(app,async url=>{
    const response=await fetch(url+'/api/health')
    assert.equal(response.status,200)
    assert.deepEqual(await response.json(),{status:'ok'})
    assert.equal(response.headers.get('cache-control'),'no-store')
    assert.equal(response.headers.get('x-content-type-options'),'nosniff')
    assert.equal(response.headers.get('referrer-policy'),'no-referrer')
    assert.equal(response.headers.get('x-frame-options'),'DENY')
    assert.ok(response.headers.get('content-security-policy')?.includes("default-src 'self'"))
  })
})

test('production mode requires HTTPS and adds the HSTS response header',async()=>{
  assert.throws(
    ()=>createApp(pool,{origin:'http://localhost:5173',secure:true,rateLimitSecret}),
    /Production requires an HTTPS APP_ORIGIN/
  )
  const app=createApp(pool,{origin:'https://helpdesk.example.test',secure:true,rateLimitSecret})
  await withServer(app,async url=>{
    const response=await fetch(url+'/api/health')
    assert.equal(response.status,200)
    assert.equal(response.headers.get('strict-transport-security'),'max-age=31536000')
  })
})

test('application origin must be an exact origin without a path',()=>{
  assert.throws(()=>createApp(pool,{origin:'https://helpdesk.example.test/',rateLimitSecret}),/APP_ORIGIN must be an exact HTTP\(S\) origin/)
  assert.throws(()=>createApp(pool,{origin:'https://helpdesk.example.test/path',rateLimitSecret}),/APP_ORIGIN must be an exact HTTP\(S\) origin/)
})
