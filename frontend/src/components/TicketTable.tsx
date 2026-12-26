import { ArrowUpRight, Inbox } from 'lucide-react'
import { Link } from 'react-router'
import { statusLabels, type Ticket } from '@/types/domain'
import { formatDate } from '@/lib/format'
export function Status({ value }: { value: Ticket['status'] }) {
  return <span className={'status status-' + value}><span className="status-dot"/>{statusLabels[value]}</span>
}
export function PriorityBadge({ value }: { value: Ticket['priority'] }) {
  return <span className={'priority priority-' + value}><span className="priority-dot"/>{value}</span>
}
export function TicketTable({ tickets, showReporter = false }: { tickets: Ticket[]; showReporter?: boolean }) {
  if (!tickets.length) return <div className="empty"><Inbox size={32}/><h3>No tickets found</h3><p>Try changing your filters or creating a new ticket.</p></div>
  return <div className="table-wrap"><table><thead><tr><th>Ticket</th><th>Category</th>{showReporter && <th>Reporter</th>}<th>Status</th><th>Priority</th><th>Created</th><th><span className="sr-only">View</span></th></tr></thead>
    <tbody>{tickets.map(t => <tr key={t.id}><td><Link className="ticket-title" to={'/tickets/' + t.id}>{t.title}</Link><span className="ticket-number">HD-{t.id}</span></td><td>{t.category}</td>{showReporter && <td>{t.reporter.name}</td>}<td><Status value={t.status}/></td><td><PriorityBadge value={t.priority}/></td><td className="whitespace-nowrap">{formatDate(t.createdAt)}</td><td><Link className="row-link" aria-label={'View '+ t.title} to={'/tickets/'+t.id}><ArrowUpRight size={17}/></Link></td></tr>)}</tbody>
  </table></div>
}
