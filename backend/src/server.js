require('dotenv').config()
const express=require('express')
const path=require('node:path')
const fs=require('node:fs')
const { createPool, verifyRuntimeRole }=require('./db')
const { authRoutes, error, limit }=require('./auth')
const { PostgresRateLimitStore }=require('./rate-limit-store')
const { ticketRoutes }=require('./tickets')
const { accountRoutes }=require('./accounts')
const mailerModule=path.basename(__dirname)==='dist'?'./mailer.js':'./mailer.ts'
const { createMailer }=require(mailerModule)

/**
 * @typedef {import('./db').DatabasePool} DatabasePool
 * @typedef {import('./types/mailer').Mailer} Mailer
 * @typedef {DatabasePool & { end: () => Promise<void> }} ClosableDatabasePool
 */

/**
 * Compose the Express application without opening a listener or owning the pool.
 * @param {DatabasePool} pool
 * @param {{ origin?: string, secure?: boolean, mail?: Mailer | null, serveFrontend?: boolean, rateLimitSecret?: string }} [options]
 * @returns {import('express').Express}
 */
function createApp(pool,{origin,secure=false,mail=null,serveFrontend=false,rateLimitSecret=process.env.RATE_LIMIT_HMAC_SECRET}={}) {
  if(!origin || new URL(origin).origin!==origin) throw new Error('APP_ORIGIN must be an exact HTTP(S) origin.')
  if(secure && !origin.startsWith('https://')) throw new Error('Production requires an HTTPS APP_ORIGIN.')
  if (typeof rateLimitSecret !== 'string' || Buffer.byteLength(rateLimitSecret, 'utf8') < 32) throw new Error('RATE_LIMIT_HMAC_SECRET must contain at least 32 bytes.')
  const app=express()
  app.disable('x-powered-by')
  if(secure) app.set('trust proxy',1)
  app.use((req,res,next)=>{
    res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"})
    if(secure) res.set('Strict-Transport-Security','max-age=31536000')
    next()
  })
  app.use('/api',(req,res,next)=>{
    res.set('Cache-Control','no-store')
    if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin!==origin) return next(error(403,'Invalid request origin.'))
    next()
  })
  app.use(express.json({limit:'32kb'}))
  app.use((req,res,next)=>{if(req.body===undefined)req.body={};next()})
  app.get('/api/health',async(req,res)=>{await pool.query('SELECT 1');res.json({status:'ok'})})
  const {router,requireUser}=authRoutes(pool,{origin,secure,mail,rateLimitSecret})
  app.use('/api/auth',router)
  app.use('/api',requireUser,limit(400,60*1000,new PostgresRateLimitStore(pool,rateLimitSecret,'api:authenticated')),accountRoutes(pool,{origin,rateLimitSecret}),ticketRoutes(pool))
  app.use('/api',(req,res)=>res.status(404).json({error:'Endpoint not found.'}))
  if(serveFrontend) {
    const directory=path.resolve(__dirname,'../../frontend/dist')
    if(!fs.existsSync(path.join(directory,'index.html'))) throw new Error('Build the frontend first.')
    app.use(express.static(directory,{index:false,dotfiles:'deny'}))
    app.get('/{*path}',(req,res)=>res.sendFile(path.join(directory,'index.html')))
  } else app.get('/',(req,res)=>res.send('HelpDesk Nexbridge API is running'))
  /** @type {import('express').ErrorRequestHandler} */
  const handleError=(err,req,res,next)=>{
    if(res.headersSent) return next(err)
    const uploadError=err.name==='MulterError'
    const status=uploadError?400:(Number.isInteger(err.status)&&err.status>=400&&err.status<=503?err.status:500)
    if(status>=500) console.error('Request failed:',err.code||err.name)
    res.status(status).json({error:uploadError?'Attachment limits exceeded (3 images, 5 MB each).':status===500||status===502?'Something went wrong. Try again or contact IT.':err.message})
  }
  app.use(handleError)
  return app
}

/**
 * Start the HTTP application using only the least-privilege runtime database role.
 * Database migrations are executed by the separately authorized release workflow.
 * @param {{
 *   env?: NodeJS.ProcessEnv,
 *   createPoolFn?: () => ClosableDatabasePool,
 *   verifyRuntimeRoleFn?: typeof verifyRuntimeRole,
 *   createAppFn?: typeof createApp,
 *   createMailerFn?: typeof createMailer,
 *   registerSignalHandlers?: boolean,
 *   log?: (message: string) => void
 * }} [options]
 * @returns {Promise<void>}
 */
async function start(options={}) {
  const env=options.env||process.env
  const pool=/** @type {ClosableDatabasePool} */ ((options.createPoolFn||createPool)())
  const log=options.log||console.log
  /** @type {import('node:http').Server | undefined} */
  let server
  try {
    await (options.verifyRuntimeRoleFn||verifyRuntimeRole)(pool,env.APP_DB_ROLE)
    const secure=env.NODE_ENV==='production'
    const app=(options.createAppFn||createApp)(pool,{
      origin:env.APP_ORIGIN,
      secure,
      mail:(options.createMailerFn||createMailer)(),
      serveFrontend:secure,
      rateLimitSecret:env.RATE_LIMIT_HMAC_SECRET
    })
    const listeningServer=app.listen(Number(env.PORT||3000),'0.0.0.0',()=>log('HelpDesk API listening.'))
    server=listeningServer
    /** @type {Promise<void>} */
    const listening= new Promise((resolve,reject)=>{
      const onListening=()=>{
        listeningServer.removeListener('error',onStartupError)
        resolve(undefined)
      }
      const onStartupError=(/** @type {Error} */ err)=>{
        listeningServer.removeListener('listening',onListening)
        reject(err)
      }
      listeningServer.once('listening',onListening)
      listeningServer.once('error',onStartupError)
    })
    await listening
    // Keep a handler after startup so later server errors do not become unhandled events.
    listeningServer.on('error',()=>log('HTTP server encountered an error.'))
    if(options.registerSignalHandlers!==false) {
      for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>listeningServer.close(()=>pool.end()))
    }
  } catch(err) {
    if(server) {
      const failedServer=server
      /** @type {Promise<void>} */
      const closing=new Promise(resolve=>{
        try { failedServer.close(()=>resolve(undefined)) } catch { resolve(undefined) }
      })
      await closing
    }
    await pool.end()
    throw err
  }
}
if(require.main===module) start().catch(err=>{console.error('Startup failed:',err.message);process.exitCode=1})
module.exports={createApp,start}
