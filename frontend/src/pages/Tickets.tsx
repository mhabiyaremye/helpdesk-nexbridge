import { useOutletContext, Link, useSearchParams } from 'react-router'
import { Search, Plus, X } from 'lucide-react'
import { useTickets } from '@/services/ticket-queries'
import { TicketTable } from '@/components/TicketTable'
import { categories, deviceTypes, type User } from '@/types/domain'

const statuses = ['all', 'active', 'open', 'in_progress', 'resolved'] as const
const priorities = ['all', 'high', 'medium', 'low']
const sorts = ['newest', 'oldest', 'priority']
const assignments = ['all', 'unassigned', 'assigned_to_me']
function valid<T extends string>(value: string | null, options: readonly T[]): T {
  return value && (options as readonly string[]).includes(value) ? value as T : options[0]
}
const statusLabels = { all: 'All tickets', active: 'Unresolved', open: 'Open', in_progress: 'In progress', resolved: 'Resolved' }

export default function Tickets() {
  const user = useOutletContext<User>()
  const [params, setParams] = useSearchParams()
  const technician = user.role === 'technician'
  const search = params.get('q') ?? ''
  const status = valid(params.get('status'), statuses)
  const priority = valid(params.get('priority'), priorities)
  const category = valid(params.get('category'), ['all', ...categories])
  const device = valid(params.get('device'), ['all', ...deviceTypes])
  const assignment = technician ? valid(params.get('assignment'), assignments) : 'all'
  const sort = valid(params.get('sort'), sorts)
  const q = useTickets(user)
  const all = q.data ?? []
  const order = { high: 0, medium: 1, low: 2 }
  const byStatus = (value: typeof statuses[number]) => all.filter(t => value === 'all' || (value === 'active' ? t.status !== 'resolved' : t.status === value))
  const tickets = byStatus(status).filter(t =>
    (priority === 'all' || t.priority === priority) &&
    (category === 'all' || t.category === category) &&
    (device === 'all' || t.deviceType === device) &&
    (assignment === 'all' || (assignment === 'unassigned' ? !t.assignedTo : t.assignedTo?.id === user.id)) &&
    [t.title, t.description, t.deviceType, t.category, t.location, technician ? t.reporter.name : '', 'HD-' + t.id].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  ).sort((a, b) => {
    if (sort === 'priority') return order[a.priority] - order[b.priority] || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    return sort === 'oldest' ? new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() : new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  })

  function filter(key: string, value: string, fallback = 'all') {
    const next = new URLSearchParams(params)
    if (!value || value === fallback) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }

  const filtered = search || status !== 'all' || priority !== 'all' || category !== 'all' || device !== 'all' || assignment !== 'all' || sort !== 'newest'
  return <>
    <div className="page-intro">
      <div><p className="eyebrow">{technician ? 'TECHNICIAN QUEUE' : 'MY SUPPORT REQUESTS'}</p><h1>{technician ? 'All tickets' : 'My tickets'}</h1><p>{technician ? 'View and classify employee-submitted requests.' : 'Track the progress of your submitted support requests.'}</p></div>
      {!technician && <Link className="primary-button" to="/tickets/new"><Plus size={18} /> New ticket</Link>}
    </div>
    <section className="panel">
      <div className="status-tabs" role="group" aria-label="Ticket status filter">{statuses.map(s => <button key={s} type="button" aria-pressed={status === s} className={status === s ? 'tab-selected' : ''} onClick={() => filter('status', s)}>{statusLabels[s]} <span>{byStatus(s).length}</span></button>)}</div>
      <div className="filters">
        <div className="search-field"><Search size={18} /><input aria-label="Search tickets" placeholder="Search requests, devices or locations..." value={search} onChange={e => filter('q', e.target.value, '')} /></div>
        <select aria-label="Filter by device" value={device} onChange={e => filter('device', e.target.value)}><option value="all">All devices</option>{deviceTypes.map(d => <option key={d}>{d}</option>)}</select>
        <select aria-label="Filter by category" value={category} onChange={e => filter('category', e.target.value)}><option value="all">All categories</option>{categories.map(c => <option key={c}>{c}</option>)}</select>
        <select aria-label="Filter by priority" value={priority} onChange={e => filter('priority', e.target.value)}><option value="all">All priorities</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select>
        {technician && <select aria-label="Filter by assignment" value={assignment} onChange={e => filter('assignment', e.target.value)}><option value="all">All assignments</option><option value="unassigned">Unassigned</option><option value="assigned_to_me">Assigned to me</option></select>}
        <select aria-label="Sort tickets" value={sort} onChange={e => filter('sort', e.target.value, 'newest')}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="priority">Priority first</option></select>
        {filtered && <button className="secondary-button clear-filters" onClick={() => setParams({}, { replace: true })}><X size={16} /> Clear</button>}
      </div>
      {q.isPending ? <p className="p-6">Loading tickets...</p> : q.isError ? <p role="alert" className="p-6">{q.error.message}</p> :
        <><TicketTable tickets={tickets} showReporter={technician} /><footer className="table-footer">{tickets.length} of {all.length} {all.length === 1 ? 'ticket' : 'tickets'}</footer></>}
    </section>
  </>
}
