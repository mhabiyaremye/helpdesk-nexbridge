const express=require('express')
const multer=require('multer')
const {randomUUID}=require('node:crypto')
const {transaction}=require('./db')
const {error}=require('./auth')
const categories=['Hardware','Software','Network','Account Access','CCTV','Attendance / Access Control','Telephony','Other']
const devices=['Windows laptop','MacBook','Desktop workstation','iPhone','Android phone','iPad / tablet','Printer / scanner','TV / monitor','CCTV camera / NVR','Fingerprint / attendance device','Network equipment','Software / account','Other']
const statuses=['open','in_progress','resolved']
const priorities=['low','medium','high']
/** @type {Record<string,string>} */
const labels={open:'Open',in_progress:'In progress',resolved:'Resolved'}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** @type {(alias: string) => string} */
const userJson=alias=>`json_build_object('id',${alias}.id,'name',${alias}.name,'role',${alias}.role,'email',${alias}.email)`
const basic=`SELECT t.id,t.title,t.description,t.category,t.device_type AS "deviceType",t.location,t.status,t.priority,t.resolution,t.created_at AS "createdAt",t.updated_at AS "updatedAt",${userJson('r')} AS reporter,CASE WHEN a.id IS NULL THEN NULL ELSE ${userJson('a')} END AS "assignedTo" FROM tickets t JOIN users r ON r.id=t.reporter_id LEFT JOIN users a ON a.id=t.assigned_to_id`

/**
 * @typedef {import('./db').DatabasePool | import('./db').DatabaseClient} TicketDatabase
 * @typedef {object} TicketRow
 * @property {number} id
 * @property {string} title
 * @property {string} description
 * @property {string} category
 * @property {string} deviceType
 * @property {string} location
 * @property {string} status
 * @property {string} priority
 * @property {string | null} resolution
 * @property {Date | string} createdAt
 * @property {Date | string} updatedAt
 * @property {Record<string, unknown>} reporter
 * @property {Record<string, unknown> | null} assignedTo
 * @typedef {object} TicketUpdateRow
 * @property {number} reporter_id
 * @property {string} title
 * @property {string} status
 * @property {string} priority
 * @property {number | null} assigned_to_id
 * @property {string | null} resolution
 * @typedef {{ id: string, name: string }} AttachmentRow
 * @typedef {{ mime_type: string, bytes: Buffer }} AttachmentDataRow
 */

/**
 * Parse a positive PostgreSQL integer ticket identifier.
 * @param {string | string[]} raw
 * @returns {number}
 */
function idValue(raw) { const id=Number(raw); if(!Number.isSafeInteger(id)||id<=0||id>2147483647) throw error(404,'Ticket not found.');return id }

/**
 * Validate and trim a text field without coercing non-string input.
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @returns {string | null}
 */
function text(value,min,max) { if(typeof value!=='string') return null;const s=value.trim();return s.length>=min&&s.length<=max?s:null }

/**
 * Restrict a route to one authenticated role.
 * @param {string} role
 * @returns {import('express').RequestHandler}
 */
function requireRole(role){return (req,res,next)=>{const user=/** @type {Express.User} */ (req.user);const allowed=role==='technician'?(user.role==='technician'||user.role==='administrator'):user.role===role;return allowed?next():next(error(403,'This action is not permitted for your role.'))}}

/**
 * Validate image signatures as well as the client-supplied MIME type.
 * @param {Express.Multer.File} file
 * @returns {boolean}
 */
function validImage(file) {
  const b=file.buffer
  return (file.mimetype==='image/png' && b.length>=24 && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ||
    (file.mimetype==='image/jpeg' && b.length>=4 && b[0]===255&&b[1]===216&&b[2]===255&&b[b.length-2]===255&&b[b.length-1]===217) ||
    (file.mimetype==='image/webp' && b.length>=16 && b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP')
}
const upload=multer({storage:multer.memoryStorage(),limits:{files:3,fileSize:5*1024*1024,fields:5,fieldSize:16000,parts:8}}).array('files',3)

/**
 * Build the SQL visibility predicate for an employee or technician.
 * @param {Express.User} user
 * @param {number} [start]
 * @returns {{clause:string,params:number[]}}
 */
function scope(user,start=1){return user.role!=='employee'?{clause:'TRUE',params:[]}:{clause:'t.reporter_id=$'+start,params:[user.id]}}

/**
 * Load a ticket and its associated activity after the caller's visibility check.
 * @param {TicketDatabase} db
 * @param {Express.User} user
 * @param {number} id
 * @returns {Promise<TicketRow & {attachments:Array<AttachmentRow & {url:string}>,comments:Array<Record<string,unknown>>,activity:Array<Record<string,unknown>>}>}
 */
async function readTicket(db,user,id) {
  const s=scope(user,2)
  const t=/** @type {TicketRow | undefined} */ ((await db.query(basic+' WHERE t.id=$1 AND '+s.clause,[id,...s.params])).rows[0])
  if(!t) throw error(404,'Ticket not found.')
  const attachments=(await db.query("SELECT id,name FROM attachments WHERE ticket_id=$1 ORDER BY id",[id])).rows.map(a=>/** @type {AttachmentRow} */ (a)).map(a=>({...a,url:'/api/tickets/'+id+'/attachments/'+a.id}))
  const comments=/** @type {Array<Record<string,unknown>>} */ ((await db.query(`SELECT c.id,c.message,c.created_at AS "createdAt",${userJson('u')} AS author FROM comments c JOIN users u ON u.id=c.author_id WHERE c.ticket_id=$1 ORDER BY c.created_at,c.id`,[id])).rows)
  const activityRows=/** @type {Array<Record<string,unknown>>} */ ((await db.query(`SELECT c.id,c.kind,c.message,c.created_at AS "createdAt",${userJson('u')} AS author FROM ticket_activity c JOIN users u ON u.id=c.author_id WHERE c.ticket_id=$1 ORDER BY c.created_at,c.id`,[id])).rows)
  return {...t,attachments,comments,activity:activityRows}
}

/**
 * Persist a ticket activity entry inside the caller's transaction.
 * @param {TicketDatabase} db
 * @param {number} id
 * @param {Express.User} user
 * @param {string} kind
 * @param {string} message
 * @returns {Promise<void>}
 */
async function activity(db,id,user,kind,message) { await db.query('INSERT INTO ticket_activity(id,ticket_id,author_id,kind,message) VALUES ($1,$2,$3,$4,$5)',[randomUUID(),id,user.id,kind,message]) }

/**
 * Create a private notification for one recipient.
 * @param {TicketDatabase} db
 * @param {number} recipient
 * @param {number} id
 * @param {string} title
 * @param {string} message
 * @returns {Promise<void>}
 */
async function notify(db,recipient,id,title,message){await db.query('INSERT INTO notifications(id,recipient_id,ticket_id,title,message) VALUES ($1,$2,$3,$4,$5)',[randomUUID(),recipient,id,title,message])}

/**
 * Notify active, activated technicians about a ticket event.
 * @param {TicketDatabase} db
 * @param {number} id
 * @param {string} title
 * @param {string} message
 * @returns {Promise<void>}
 */
async function notifyTechnicians(db,id,title,message) {
  const recipients=(await db.query("SELECT id FROM users WHERE role IN ('technician','administrator') AND active AND password_hash IS NOT NULL")).rows
  for(const person of recipients) await notify(db,/** @type {{id:number}} */ (person).id,id,title,message)
}

/**
 * Register ticket, attachment, comment, activity and notification routes.
 * @param {import('./db').DatabasePool} pool
 * @returns {import('express').Router}
 */
function ticketRoutes(pool) {
  const router=express.Router()
  router.get('/technicians',requireRole('technician'),async(req,res)=>{
    res.json((await pool.query("SELECT id,name,email,role FROM users WHERE role IN ('technician','administrator') AND active AND password_hash IS NOT NULL ORDER BY name")).rows)
  })
  router.get('/tickets',async(req,res)=>{
    const user=/** @type {Express.User} */ (req.user)
    const s=scope(user)
    const list=(await pool.query(basic+' WHERE '+s.clause+' ORDER BY t.created_at DESC,t.id DESC',s.params)).rows
    res.json(list.map(t=>({...t,attachments:[],comments:[],activity:[]})))
  })
  router.post('/tickets',requireRole('employee'),upload,async(req,res)=>{
    const user=/** @type {Express.User} */ (req.user)
    const {category,deviceType}=req.body
    const title=text(req.body.title,3,120),description=text(req.body.description,5,3000),location=text(req.body.location??'',0,100)
    if(!title||!description||location===null||!categories.includes(category)||!devices.includes(deviceType)) throw error(400,'Enter valid issue details, device, category and location.')
    const files=/** @type {Express.Multer.File[]} */ (req.files ?? [])
    if(files.some(f=>!validImage(f)||!text(f.originalname,1,200))) throw error(400,'Select supported PNG, JPEG or WebP images, up to 5 MB each.')
    const ticket=await transaction(pool,async db=>{
      const created=/** @type {{id:number}} */ ((await db.query('INSERT INTO tickets(reporter_id,title,description,category,device_type,location) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',[user.id,title,description,category,deviceType,location])).rows[0])
      const id=created.id
      for(const f of files) await db.query('INSERT INTO attachments(id,ticket_id,name,mime_type,bytes) VALUES ($1,$2,$3,$4,$5)',[randomUUID(),id,f.originalname,f.mimetype,f.buffer])
      await activity(db,id,user,'created','Submitted the support request.')
      await notifyTechnicians(db,id,'New support request',user.name+' submitted HD-'+id+', '+title+'.')
      return readTicket(db,user,id)
    })
    res.status(201).json(ticket)
  })
  router.get('/tickets/:id',async(req,res)=>res.json(await readTicket(pool,/** @type {Express.User} */ (req.user),idValue(req.params.id))))
  router.patch('/tickets/:id',requireRole('technician'),async(req,res)=>{
    const user=/** @type {Express.User} */ (req.user)
    const id=idValue(req.params.id), {status,priority,assignedToId}=req.body
    if(!statuses.includes(status)||!priorities.includes(priority)||!(assignedToId===null||Number.isSafeInteger(assignedToId)&&assignedToId>0&&assignedToId<=2147483647)) throw error(400,'Choose a valid status, priority and technician.')
    const resolution=status==='resolved'?text(req.body.resolution,1,3000):''
    if(resolution===null) throw error(400,'Enter resolution notes before resolving.')
    if(status!=='open'&&!assignedToId) throw error(400,'Assign a technician before starting or resolving.')
    const ticket=await transaction(pool,async db=>{
      const old=/** @type {TicketUpdateRow | undefined} */ ((await db.query('SELECT * FROM tickets WHERE id=$1 FOR UPDATE',[id])).rows[0])
      if(!old) throw error(404,'Ticket not found.')
      const assignee=assignedToId===null?null:/** @type {{id:number,name:string}|undefined} */ ((await db.query("SELECT id,name FROM users WHERE id=$1 AND role IN ('technician','administrator') AND active AND password_hash IS NOT NULL",[assignedToId])).rows[0])
      if(assignedToId!==null&&!assignee) throw error(400,'Choose an active technician.')
      /** @type {Array<[string,string]>} */
      const changes=[]
      if(old.assigned_to_id!==assignedToId) changes.push(['assigned',assignee?'Assigned to '+assignee.name+'.':'Removed technician assignment.'])
      if(old.status!==status) changes.push(['status','Status changed from '+labels[old.status]+' to '+labels[status]+'.'])
      if(old.priority!==priority) changes.push(['priority','Priority changed to '+priority+'.'])
      if(resolution&&old.resolution!==resolution) changes.push(['resolution',resolution])
      if(changes.length) {
        await db.query('UPDATE tickets SET status=$1,priority=$2,assigned_to_id=$3,resolution=$4,updated_at=now() WHERE id=$5',[status,priority,assignedToId,resolution,id])
        for(const [kind,message] of changes) await activity(db,id,user,kind,message)
        const resolved=old.status!=='resolved'&&status==='resolved'
        await notify(db,old.reporter_id,id,resolved?'Ticket resolved':old.status!==status?'Ticket status updated':'Ticket updated',resolved?'Your request HD-'+id+', '+old.title+', has been resolved. Review the resolution notes.':'HD-'+id+' is now '+labels[status]+'.')
        if(assignedToId && assignedToId!==user.id && old.assigned_to_id!==assignedToId) await notify(db,assignedToId,id,'Ticket assigned','HD-'+id+' was assigned to you.')
      }
      return readTicket(db,user,id)
    })
    res.json(ticket)
  })
  router.post('/tickets/:id/comments',async(req,res)=>{
    const user=/** @type {Express.User} */ (req.user)
    const id=idValue(req.params.id), message=text(req.body.message,1,1000)
    if(!message) throw error(400,'Write an update of 1–1000 characters.')
    const ticket=await transaction(pool,async db=>{
      const s=scope(user,2)
      const old=/** @type {TicketUpdateRow | undefined} */ ((await db.query('SELECT t.* FROM tickets t WHERE t.id=$1 AND '+s.clause+' FOR UPDATE',[id,...s.params])).rows[0])
      if(!old) throw error(404,'Ticket not found.')
      await db.query('INSERT INTO comments(id,ticket_id,author_id,message) VALUES ($1,$2,$3,$4)',[randomUUID(),id,user.id,message])
      await db.query('UPDATE tickets SET updated_at=now() WHERE id=$1',[id])
      await activity(db,id,user,'comment','Added a ticket update.')
      const notice=user.name+' added an update to HD-'+id+'.'
      if(user.role!=='employee') await notify(db,old.reporter_id,id,'New ticket reply',notice)
      else if(old.assigned_to_id) await notify(db,old.assigned_to_id,id,'New ticket reply',notice)
      else await notifyTechnicians(db,id,'New ticket reply',notice)
      return readTicket(db,user,id)
    })
    res.status(201).json(ticket)
  })
  router.get('/tickets/:id/attachments/:attachmentId',async(req,res)=>{
    const user=/** @type {Express.User} */ (req.user)
    const id=idValue(req.params.id),attachmentId=req.params.attachmentId
    if(!uuid.test(attachmentId)) throw error(404,'Attachment not found.')
    const s=scope(user,3)
    const a=/** @type {AttachmentDataRow | undefined} */ ((await pool.query('SELECT a.mime_type,a.bytes FROM attachments a JOIN tickets t ON t.id=a.ticket_id WHERE t.id=$1 AND a.id=$2 AND '+s.clause,[id,attachmentId,...s.params])).rows[0])
    if(!a) throw error(404,'Attachment not found.')
    res.type(a.mime_type).set('Cache-Control','private, no-store').send(a.bytes)
  })
  router.get('/notifications',async(req,res)=>{
    const user=/** @type {Express.User} */ (req.user)
    res.json((await pool.query('SELECT id,recipient_id AS "recipientId",ticket_id AS "ticketId",title,message,created_at AS "createdAt",read_at AS "readAt" FROM notifications WHERE recipient_id=$1 ORDER BY created_at DESC,id DESC',[user.id])).rows)
  })
  router.patch('/notifications/read-all',async(req,res)=>{
    const user=/** @type {Express.User} */ (req.user)
    await pool.query('UPDATE notifications SET read_at=now() WHERE recipient_id=$1 AND read_at IS NULL',[user.id]);res.status(204).end()
  })
  router.patch('/notifications/:id/read',async(req,res)=>{
    const user=/** @type {Express.User} */ (req.user)
    if(!uuid.test(req.params.id)) throw error(404,'Notification not found.')
    const result=await pool.query('UPDATE notifications SET read_at=coalesce(read_at,now()) WHERE recipient_id=$1 AND id=$2',[user.id,req.params.id])
    if(!result.rowCount) throw error(404,'Notification not found.')
    res.status(204).end()
  })
  return router
}
module.exports={ticketRoutes,validImage}
