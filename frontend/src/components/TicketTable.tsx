import { ArrowUpRight, Inbox } from 'lucide-react'
import { Link } from 'react-router'
import { statusLabels, type Ticket } from '@/types/domain'
import { formatDate } from '@/lib/format'

export function Status({ value }: { value: Ticket['status'] }) {
  return <span className={'status status-' + value}><span className="status-dot" />{statusLabels[value]}</span>
}
export function PriorityBadge({ value }: { value: Ticket['priority'] }) {
  return <span className={'priority priority-' + value}><span className="priority-dot" />{value}</span>
}
export function TicketTable({ tickets, showReporter = false }: { tickets: Ticket[]; showReporter?: boolean }) {
  if (!tickets.length) return <div className="empty"><Inbox size={32} /><h3>No tickets to display</h3><p>There are no requests in this view.</p></div>
  return <div className="table-wrap">
    <table className="responsive-ticket-table">
      <thead><tr><th scope="col">Ticket</th><th scope="col">Device / issue</th>{showReporter && <th scope="col">Reporter</th>}<th scope="col">Assigned to</th><th scope="col">Status</th><th scope="col">Priority</th><th scope="col">Created</th><th scope="col"><span className="sr-only">View</span></th></tr></thead>
      <tbody>{tickets.map(t => <tr key={t.id}>
        <td className="ticket-identity"><Link className="ticket-title" to={'/tickets/' + t.id}>{t.title}</Link><span className="ticket-number">HD-{t.id}</span></td>
        <td data-label="Device / issue"><span className="table-device">{t.deviceType}</span><span className="ticket-number">{t.category}</span></td>
        {showReporter && <td data-label="Reporter">{t.reporter.name}</td>}<td data-label="Assigned to">{t.assignedTo?.name ?? "Unassigned"}</td>
        <td data-label="Status"><Status value={t.status} /></td>
        <td data-label="Priority"><PriorityBadge value={t.priority} /></td>
        <td data-label="Created" className="whitespace-nowrap">{formatDate(t.createdAt)}</td>
        <td className="ticket-view"><Link className="row-link" aria-label={'View ' + t.title} to={'/tickets/' + t.id}><ArrowUpRight size={17} /></Link></td>
      </tr>)}</tbody>
    </table>
  </div>
}
