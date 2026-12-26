import { Link, useOutletContext } from 'react-router'
import { AlertTriangle, ArrowRight, CircleAlert, CircleCheck, Clock3, Plus, Ticket as TicketIcon, ListChecks } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { deviceTypes, type Ticket, type User } from '@/types/domain'
import { useTickets } from '@/services/ticket-queries'
import { TicketTable } from '@/components/TicketTable'

type Metric = { label: string; count: number; icon: LucideIcon; tone: string; to: string; description: string }

function MetricGrid({ metrics }: { metrics: Metric[] }) {
  return (
    <div className="stats-grid">
      {metrics.map(({ label, count, icon: Icon, tone, to, description }) => (
        <Link className="stat-card metric-link" to={to} key={label}>
          <div className="metric-top"><span className={'stat-icon ' + tone}><Icon size={22} /></span><ArrowRight className="metric-arrow" size={16} /></div>
          <div className="stat-label">{label}</div>
          <strong>{count}</strong>
          <small>{description}</small>
        </Link>
      ))}
    </div>
  )
}

function TicketSection({ title, subtitle, tickets, to, showReporter = false }: {
  title: string; subtitle: string; tickets: Ticket[]; to: string; showReporter?: boolean
}) {
  return (
    <section className="panel dashboard-section">
      <div className="panel-heading">
        <div><h2>{title}</h2><p>{subtitle}</p></div>
        <Link className="text-link" to={to}>View all <ArrowRight size={16} /></Link>
      </div>
      <TicketTable tickets={tickets} showReporter={showReporter} />
    </section>
  )
}

function EmployeeDashboard({ tickets }: { tickets: Ticket[] }) {
  const active = tickets.filter(ticket => ticket.status !== 'resolved')
  const resolved = tickets.filter(ticket => ticket.status === 'resolved')
  const metrics: Metric[] = [
    { label: 'My requests', count: tickets.length, icon: TicketIcon, tone: 'blue', to: '/tickets', description: 'All requests you submitted' },
    { label: 'Awaiting support', count: tickets.filter(t => t.status === 'open').length, icon: CircleAlert, tone: 'amber', to: '/tickets?status=open', description: 'Waiting for IT to review' },
    { label: 'In progress', count: tickets.filter(t => t.status === 'in_progress').length, icon: Clock3, tone: 'purple', to: '/tickets?status=in_progress', description: 'IT is working on the issue' },
    { label: 'Resolved', count: resolved.length, icon: CircleCheck, tone: 'green', to: '/tickets?status=resolved', description: 'Completed support requests' },
  ]
  return <>
    <MetricGrid metrics={metrics} />
    <section className="employee-action">
      <div className="employee-action-icon"><Plus size={26} /></div>
      <div><h2>Need IT assistance?</h2><p>Describe the issue, attach a screenshot if helpful, and follow the progress of your request.</p></div>
      <Link className="primary-button" to="/tickets/new">Submit a request <ArrowRight size={17} /></Link>
    </section>
    <TicketSection title="My active requests" subtitle="Follow requests still awaiting support or being investigated." tickets={active.slice(0, 5)} to="/tickets?status=active" />
    <TicketSection title="Recently resolved" subtitle="Review completed requests and resolution notes." tickets={resolved.slice(0, 3)} to="/tickets?status=resolved" />
  </>
}

function TechnicianDashboard({ tickets }: { tickets: Ticket[] }) {
  const active = tickets.filter(t => t.status !== 'resolved')
  const urgent = active.filter(t => t.priority === 'high')
  const resolved = tickets.filter(t => t.status === 'resolved')
  const waiting = tickets.filter(t => t.status === 'open')
  const unassigned = active.filter(t => !t.assignedTo)
  const metrics: Metric[] = [
    { label: 'Open queue', count: waiting.length, icon: CircleAlert, tone: 'amber', to: '/tickets?status=open', description: 'Requests awaiting triage' },
    { label: 'In progress', count: tickets.filter(t => t.status === 'in_progress').length, icon: Clock3, tone: 'purple', to: '/tickets?status=in_progress', description: 'Issues being investigated' },
    { label: 'High priority', count: urgent.length, icon: AlertTriangle, tone: 'red', to: '/tickets?status=active&priority=high', description: 'Active tickets needing attention' },
    { label: 'Resolved', count: resolved.length, icon: CircleCheck, tone: 'green', to: '/tickets?status=resolved', description: 'Completed across the team' },
  ]
  const order = { high: 0, medium: 1, low: 2 }
  const queue = [...active].sort((a, b) => order[a.priority] - order[b.priority] || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
  return <>
    <MetricGrid metrics={metrics} />
    <div className="technician-summary">
      <section className="panel workload-panel">
        <div className="panel-heading"><div><h2>Queue summary</h2><p>Current operational workload</p></div><ListChecks size={22} className="text-blue-600" /></div>
        <div className="workload-body">
          <div className="workload-total"><strong>{active.length}</strong><span> active of {tickets.length} total tickets</span></div>
          <div className="workload-progress" role="img" aria-label={active.length + ' active and ' + resolved.length + ' resolved tickets'}>
            <span style={{width: (tickets.length ? active.length / tickets.length * 100 : 0) + '%'}} />
          </div>
          <div className="workload-legend"><span><i />Active {active.length}</span><span><i />Resolved {resolved.length}</span></div>
          <div className="queue-links"><Link className="text-link" to="/tickets?status=active">Review active queue <ArrowRight size={16} /></Link><Link className="text-link" to="/tickets?status=active&assignment=unassigned">{unassigned.length} unassigned <ArrowRight size={16} /></Link></div>
        </div>
      </section>
      <section className="panel workload-panel">
        <div className="panel-heading"><div><h2>Active by device</h2><p>Affected equipment and services</p></div></div>
        <div className="category-list">{active.length === 0 && <p className="form-hint">No active incidents.</p>}{(deviceTypes.filter(device => active.some(ticket => ticket.deviceType === device))).map(device => {
          const count = active.filter(ticket => ticket.deviceType === device).length
          return <Link key={device} to={'/tickets?status=active&device=' + encodeURIComponent(device)} className="category-row"><span>{device}</span><span className="category-bar"><i style={{width: (active.length ? count / active.length * 100 : 0) + '%'}} /></span><strong>{count}</strong></Link>
        })}</div>
      </section>
    </div>
    <TicketSection title="Priority work queue" subtitle="Active tickets ordered by priority, then oldest first." tickets={queue.slice(0, 5)} to="/tickets?status=active&sort=priority" showReporter />
    <TicketSection title="Recently resolved" subtitle="Completed incidents and resolution records." tickets={resolved.slice(0, 3)} to="/tickets?status=resolved" showReporter />
  </>
}

export default function Dashboard() {
  const user = useOutletContext<User>()
  const query = useTickets(user)
  const technician = user.role === 'technician'
  return <>
    <div className="page-intro">
      <div>
        <p className="eyebrow">{technician ? 'TECHNICIAN · OPERATIONS' : 'EMPLOYEE · MY SUPPORT'}</p>
        <h1>Welcome, {user.name.split(' ')[0]}</h1>
        <p>{technician ? 'Triage incidents, manage the support queue, and track resolutions.' : 'Request IT support and follow the progress of your own tickets.'}</p>
      </div>
      {technician ? <Link className="primary-button" to="/tickets?status=active"><ListChecks size={18} /> Manage queue</Link> : <Link className="primary-button" to="/tickets/new"><Plus size={18} /> New ticket</Link>}
    </div>
    {query.isPending ? <div role="status">Loading tickets…</div>
      : query.isError ? <div role="alert">{query.error.message}</div>
      : technician ? <TechnicianDashboard tickets={query.data} /> : <EmployeeDashboard tickets={query.data} />}
  </>
}
