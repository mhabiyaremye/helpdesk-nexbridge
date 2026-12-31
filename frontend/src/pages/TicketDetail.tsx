import { useState, type FormEvent } from 'react'
import { useOutletContext, useParams, Link } from 'react-router'
import { ArrowLeft, FileImage, CircleCheck, MessageSquare, UserRound, History } from 'lucide-react'
import { useTicket, useUpdateTicket, useAddComment, useTechnicians } from '@/services/ticket-queries'
import { Status, PriorityBadge } from '@/components/TicketTable'
import { formatDate, formatDateTime } from '@/lib/format'
import type { User, Ticket, TicketStatus, Priority } from '@/types/domain'

function TechnicianForm({ user, ticket }: { user: User; ticket: Ticket }) {
  const save = useUpdateTicket(user, ticket.id)
  const technicians = useTechnicians(user)
  const [status, setStatus] = useState(ticket.status)
  const [priority, setPriority] = useState(ticket.priority)
  const [assignedToId, setAssignedToId] = useState(ticket.assignedTo?.id ?? null)
  const [resolution, setResolution] = useState(ticket.resolution)
  const [saved, setSaved] = useState(false)

  function submit(e: FormEvent) {
    e.preventDefault()
    setSaved(false)
    save.mutate({ status, priority, assignedToId, resolution }, { onSuccess: () => setSaved(true) })
  }
  return <form className="panel form-panel" onSubmit={submit}>
    <div className="form-section">
      <h2>Manage ticket</h2>
      <label htmlFor="assigned-to">Assigned technician</label>
      <select id="assigned-to" value={assignedToId ?? ''} onChange={e => setAssignedToId(e.target.value ? Number(e.target.value) : null)}><option value="">Unassigned</option>{technicians.data?.map(tech=><option key={tech.id} value={tech.id}>{tech.name}{tech.id===user.id?" (me)":""}</option>)}</select>
      <label htmlFor="status">Status</label>
      <select id="status" value={status} onChange={e => setStatus(e.target.value as TicketStatus)}><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option></select>
      <label htmlFor="priority">Priority</label>
      <select id="priority" value={priority} onChange={e => setPriority(e.target.value as Priority)}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select>
      <label htmlFor="resolution">Resolution notes</label>
      <textarea id="resolution" rows={4} value={resolution} maxLength={3000} onChange={e => setResolution(e.target.value)} required={status === 'resolved'} disabled={status !== 'resolved'} placeholder={status === 'resolved' ? 'Document the completed work…' : 'Select Resolved to record the final outcome.'} />
      <p className="form-hint">Assign a technician before starting or resolving a ticket. Progress updates can be posted in the conversation.</p>
      {save.error && <p role="alert" className="form-error">{save.error.message}</p>}
      {saved && <p role="status" className="text-green-700 text-sm">Ticket updated.</p>}
      {technicians.isError&&<p role="alert" className="form-error">Unable to load technicians. Refresh and try again.</p>}
      <button className="primary-button" disabled={save.isPending || technicians.isPending || technicians.isError}>{save.isPending ? 'Saving…' : 'Save changes'}</button>
    </div>
  </form>
}

function Conversation({ user, ticket }: { user: User; ticket: Ticket }) {
  const add = useAddComment(user, ticket.id)
  const [message, setMessage] = useState('')
  function submit(e: FormEvent) {
    e.preventDefault()
    add.mutate(message, { onSuccess: () => setMessage('') })
  }
  return <section className="panel">
    <div className="panel-heading"><div><h2>Ticket conversation</h2><p>Updates shared between the employee and IT.</p></div><MessageSquare size={20} className="text-blue-600" /></div>
    <div className="conversation-body">
      {ticket.comments.length ? ticket.comments.map(comment => <article className="comment-item" key={comment.id}><div className="comment-avatar"><UserRound size={17} /></div><div><div className="comment-heading"><strong>{comment.author.name}</strong><span className="comment-role">{comment.author.role === 'administrator' ? 'IT Administrator' : comment.author.role === 'technician' ? 'IT Technician' : 'Employee'}</span></div><small>{formatDateTime(comment.createdAt)}</small><p>{comment.message}</p></div></article>) : <p className="form-hint">No conversation updates yet.</p>}
      <form className="comment-form" onSubmit={submit}>
        <label htmlFor="ticket-comment">Add a ticket update</label>
        <textarea id="ticket-comment" rows={3} maxLength={1000} required value={message} onChange={e => setMessage(e.target.value)} placeholder="Share a follow-up or troubleshooting update." />
        <div className="comment-footer"><small>{message.length}/1000</small><button type="submit" className="primary-button" disabled={!message.trim() || add.isPending}>{add.isPending ? 'Posting…' : 'Post update'}</button></div>
        {add.error && <p role="alert" className="form-error">{add.error.message}</p>}
      </form>
    </div>
  </section>
}

function Timeline({ ticket }: { ticket: Ticket }) {
  return <section className="panel">
    <div className="panel-heading"><div><h2>Activity history</h2><p>Recorded changes to this ticket.</p></div><History size={19} className="text-blue-600" /></div>
    <ol className="timeline">{[...ticket.activity].reverse().map(item => <li key={item.id}><span className="timeline-dot" /><div><strong>{item.author.name}</strong><p>{item.message}</p><small>{formatDateTime(item.createdAt)}</small></div></li>)}</ol>
  </section>
}

export default function TicketDetail() {
  const user = useOutletContext<User>()
  const { id } = useParams()
  const q = useTicket(user, Number(id))
  if (q.isPending) return <p role="status">Loading ticket...</p>
  if (q.isError) return <><Link className="back-link" to="/tickets"><ArrowLeft size={17} /> Back to tickets</Link><div className="panel p-6"><p role="alert">{q.error.message}</p><p className="form-hint">This request does not exist or is not available in your workspace.</p></div></>
  const t = q.data
  return <>
    <Link className="back-link" to="/tickets"><ArrowLeft size={17} /> Back to tickets</Link>
    <div className="page-intro"><div><p className="eyebrow">HD-{t.id}</p><h1>{t.title}</h1><p>Submitted {formatDate(t.createdAt)} by {t.reporter.name}</p></div><Status value={t.status} /></div>
    {t.status === 'resolved' && <div className="resolved-banner"><CircleCheck size={25} /><div><strong>This ticket is resolved</strong><p>{t.assignedTo?.name ?? 'IT Support'} recorded the resolution. Review the notes below; post a follow-up if the issue continues.</p></div></div>}
    <div className="detail-grid">
      <div className="detail-main">
        <section className="panel"><div className="form-section">
          <h2>Description</h2><p className="description">{t.description}</p>
          <hr /><h2>Attachments</h2>
          {t.attachments.length ? t.attachments.map(a => <figure key={a.id} className="image-attachment"><img src={a.url} alt={'Screenshot: ' + a.name} /><figcaption><FileImage size={16} />{a.name}</figcaption></figure>) : <p>No attachments provided.</p>}
          <hr /><h2>Resolution</h2><p className="description">{t.resolution || 'No resolution notes yet.'}</p>
        </div></section>
        <Conversation key={t.id} user={user} ticket={t} />
        <Timeline ticket={t} />
      </div>
      <div className="detail-aside">
        <section className="panel"><div className="form-section"><h2>Ticket information</h2><dl className="details-list">
          <dt>Status</dt><dd><Status value={t.status} /></dd><dt>Priority</dt><dd><PriorityBadge value={t.priority} /></dd><dt>Issue category</dt><dd>{t.category}</dd><dt>Affected device</dt><dd>{t.deviceType}</dd><dt>Location</dt><dd>{t.location || 'Not specified'}</dd><dt>Assigned technician</dt><dd>{t.assignedTo?.name ?? 'Unassigned'}</dd><dt>Updated</dt><dd>{formatDateTime(t.updatedAt)}</dd>
        </dl></div></section>
        {user.role !== 'employee' && <TechnicianForm key={t.id} ticket={t} user={user} />}
      </div>
    </div>
  </>
}
