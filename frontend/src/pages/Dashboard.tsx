import { useOutletContext, Link } from 'react-router'
import { Ticket, Clock3, CircleCheck, CircleAlert, Plus, ArrowRight } from 'lucide-react'
import type { User } from '@/types/domain'
import { useTickets } from '@/services/ticket-queries'
import { TicketTable } from '@/components/TicketTable'
export default function Dashboard() {
  const user = useOutletContext<User>()
  const query = useTickets(user)
  const tickets = query.data ?? []
  const info = [
    {label: 'Total tickets', count: tickets.length, icon: Ticket, tone: 'blue'},
    {label: 'Open', count: tickets.filter(t=>t.status==='open').length, icon: CircleAlert, tone: 'amber'},
    {label: 'In progress', count: tickets.filter(t=>t.status==='in_progress').length, icon: Clock3, tone:'purple'},
    {label: 'Resolved', count: tickets.filter(t=>t.status==='resolved').length, icon: CircleCheck, tone:'green'},
  ]
  return <><div className="page-intro"><div><p className="eyebrow">OVERVIEW</p><h1>Welcome, {user.name.split(' ')[0]}</h1><p>Track and manage IT support requests in one place.</p></div><Link className="primary-button" to="/tickets/new"><Plus size={18}/> New ticket</Link></div>
    {query.isPending ? <div role="status">Loading tickets…</div> : query.isError ? <div role="alert">{query.error.message}</div> : <>
    <div className="stats-grid">{info.map(({label,count,icon:Icon,tone})=><div className="stat-card" key={label}><div className={'stat-icon '+tone}><Icon size={22}/></div><div className="stat-label">{label}</div><strong>{count}</strong></div>)}</div>
    <section className="panel recent"><div className="panel-heading"><div><h2>Recent tickets</h2><p>Latest support requests and their progress.</p></div><Link className="text-link" to="/tickets">View all <ArrowRight size={16}/></Link></div><TicketTable tickets={tickets.slice(0,5)} showReporter={user.role==='technician'}/></section></>}
  </>
}
