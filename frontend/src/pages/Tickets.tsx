import { useState } from 'react'
import { useOutletContext, Link } from 'react-router'
import { Search, Plus } from 'lucide-react'
import { useTickets } from '@/services/ticket-queries'
import { TicketTable } from '@/components/TicketTable'
import type { User } from '@/types/domain'
export default function Tickets() {
  const user = useOutletContext<User>()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [priority, setPriority] = useState('all')
  const q = useTickets(user)
  const tickets = (q.data ?? []).filter(t => (status==='all'||t.status===status) && (priority==='all'||t.priority===priority) && [t.title,t.category,t.reporter.name,'HD-'+t.id].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  return <><div className="page-intro"><div><p className="eyebrow">TICKETS</p><h1>{user.role==='technician'?'All tickets':'My tickets'}</h1><p>Find and follow support requests.</p></div><Link className="primary-button" to="/tickets/new"><Plus size={18}/> New ticket</Link></div>
  <section className="panel"><div className="filters"><div className="search-field"><Search size={18}/><input aria-label="Search tickets" placeholder="Search tickets..." value={search} onChange={e=>setSearch(e.target.value)}/></div><select aria-label="Filter by status" value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All statuses</option><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option></select><select aria-label="Filter by priority" value={priority} onChange={e=>setPriority(e.target.value)}><option value="all">All priorities</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></div>
  {q.isPending?<p className="p-6">Loading tickets...</p>:q.isError?<p role="alert" className="p-6">{q.error.message}</p>:<><TicketTable tickets={tickets} showReporter={user.role==='technician'}/><footer className="table-footer">{tickets.length} {tickets.length===1?'ticket':'tickets'} found</footer></>}
  </section></>
}
