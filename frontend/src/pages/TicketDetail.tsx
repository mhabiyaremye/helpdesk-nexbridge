import { useState, type FormEvent } from 'react'
import { useOutletContext, useParams, Link } from 'react-router'
import { ArrowLeft, FileImage } from 'lucide-react'
import { useTicket, useUpdateTicket } from '@/services/ticket-queries'
import { Status, PriorityBadge } from '@/components/TicketTable'
import { formatDate } from '@/lib/format'
import type { User, Ticket, TicketStatus, Priority } from '@/types/domain'
function TechnicianForm({user,ticket}:{user:User;ticket:Ticket}) {
 const save=useUpdateTicket(user,ticket.id)
 const [status,setStatus]=useState(ticket.status)
 const [priority,setPriority]=useState(ticket.priority)
 const [resolution,setResolution]=useState(ticket.resolution)
 const [saved,setSaved]=useState(false)
 function submit(e:FormEvent){e.preventDefault();setSaved(false);save.mutate({status,priority,resolution},{onSuccess:()=>setSaved(true)})}
 return <form className="panel form-panel" onSubmit={submit}><div className="form-section"><h2>Manage ticket</h2><label htmlFor="status">Status</label><select id="status" value={status} onChange={e=>setStatus(e.target.value as TicketStatus)}><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option></select><label htmlFor="priority">Priority</label><select id="priority" value={priority} onChange={e=>setPriority(e.target.value as Priority)}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select><label htmlFor="resolution">Resolution notes</label><textarea id="resolution" rows={4} value={resolution} onChange={e=>setResolution(e.target.value)} required={status==='resolved'} placeholder="Document work completed..."/>{save.error&&<p role="alert" className="form-error">{save.error.message}</p>}{saved&&<p role="status" className="text-green-700 text-sm">Demo ticket updated.</p>}<button className="primary-button" disabled={save.isPending}>{save.isPending?'Saving…':'Save changes'}</button></div></form>
}
export default function TicketDetail(){
 const user=useOutletContext<User>()
 const {id}=useParams()
 const q=useTicket(user,Number(id))
 if(q.isPending)return <p>Loading ticket...</p>
 if(q.isError)return <><Link className="back-link" to="/tickets"><ArrowLeft size={17}/> Back</Link><p role="alert">{q.error.message}</p></>
 const t=q.data
 return <><Link className="back-link" to="/tickets"><ArrowLeft size={17}/> Back to tickets</Link><div className="page-intro"><div><p className="eyebrow">HD-{t.id}</p><h1>{t.title}</h1><p>Submitted {formatDate(t.createdAt)} by {t.reporter.name}</p></div><Status value={t.status}/></div><div className="detail-grid"><section className="panel"><div className="form-section"><h2>Description</h2><p className="description">{t.description}</p><hr/><h2>Attachments</h2>{t.attachments.length?t.attachments.map(a=><figure key={a.id} className="image-attachment"><img src={a.url} alt={'Screenshot: '+a.name}/><figcaption><FileImage size={16}/>{a.name}</figcaption></figure>):<p>No attachments provided.</p>}<hr/><h2>Resolution</h2><p className="description">{t.resolution||'No resolution notes yet.'}</p></div></section><div className="detail-aside"><section className="panel"><div className="form-section"><h2>Ticket information</h2><dl className="details-list"><dt>Status</dt><dd><Status value={t.status}/></dd><dt>Priority</dt><dd><PriorityBadge value={t.priority}/></dd><dt>Category</dt><dd>{t.category}</dd><dt>Updated</dt><dd>{formatDate(t.updatedAt)}</dd></dl></div></section>{user.role==='technician'&&<TechnicianForm key={t.id} ticket={t} user={user}/>}</div></div></>
}
