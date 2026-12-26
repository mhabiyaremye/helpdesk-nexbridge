import { statusLabels, type Ticket, type User, type NewTicket, type TicketUpdate, type TicketEvent, type TicketNotification } from '@/types/domain'
import { validateNewTicket } from '@/lib/ticket-validation'

export const demoUsers: Record<User['role'], User> = {
  employee: { id: 1, name: 'Alex Morgan', email: 'employee@example.test', role: 'employee' },
  technician: { id: 2, name: 'Jordan Lee', email: 'technician@example.test', role: 'technician' },
}
const other: User = { id: 3, name: 'Sam Taylor', email: 'sam@example.test', role: 'employee' }
const date = (days: number) => new Date(Date.now() - days * 86400000).toISOString()
type Seed = Omit<Ticket, 'assignedTo' | 'comments' | 'activity'>
const seeds: Seed[] = [
  { id: 1048, title: 'VPN connection keeps dropping', deviceType: 'MacBook', location: 'Customer support', description: 'The VPN disconnects when I open the reporting application. Restarting the client did not resolve the issue.', category: 'Network', status: 'open', priority: 'high', reporter: demoUsers.employee, createdAt: date(0), updatedAt: date(0), resolution: '', attachments: [] },
  { id: 1047, title: 'Unable to scan to workstation', deviceType: 'Printer / scanner', location: 'Main office', description: 'The shared printer prints normally, but scanning to the workstation fails.', category: 'Hardware', status: 'in_progress', priority: 'medium', reporter: other, createdAt: date(1), updatedAt: date(0), resolution: '', attachments: [] },
  { id: 1046, title: 'Access to shared folder', deviceType: 'Software / account', location: 'Customer support', description: 'I cannot access the training folder.', category: 'Account Access', status: 'resolved', priority: 'low', reporter: demoUsers.employee, createdAt: date(2), updatedAt: date(1), resolution: 'The technician confirmed the correct access permissions.', attachments: [] },
  { id: 1045, title: 'Meeting room display not detected', deviceType: 'TV / monitor', location: 'Admin room', description: 'The display does not detect the laptop input.', category: 'Hardware', status: 'open', priority: 'medium', reporter: other, createdAt: date(3), updatedAt: date(3), resolution: '', attachments: [] },
  { id: 1044, title: 'Reporting application crashes', deviceType: 'Windows laptop', location: 'Customer support', description: 'The application closes while opening reports.', category: 'Software', status: 'in_progress', priority: 'high', reporter: demoUsers.employee, createdAt: date(4), updatedAt: date(2), resolution: '', attachments: [] },
  { id: 1043, title: 'Camera feed unavailable', deviceType: 'CCTV camera / NVR', location: 'Server room', description: 'One demonstration monitor shows no camera feed.', category: 'CCTV', status: 'resolved', priority: 'medium', reporter: other, createdAt: date(5), updatedAt: date(4), resolution: 'Input connection checked and restored.', attachments: [] },
]
function event(author: User, kind: TicketEvent['kind'], message: string, createdAt = new Date().toISOString()): TicketEvent {
  return { id: crypto.randomUUID(), author, kind, message, createdAt }
}

function seedTickets(): Ticket[] {
  return seeds.map(ticket => {
    const assignedTo = ticket.status === 'open' ? null : demoUsers.technician
    const activity = [event(ticket.reporter, 'created', 'Submitted the support request.', ticket.createdAt)]
    if (assignedTo) {
      activity.push(event(assignedTo, 'assigned', 'Assigned to ' + assignedTo.name + '.', ticket.updatedAt))
      activity.push(event(assignedTo, 'status', 'Status changed to ' + statusLabels[ticket.status] + '.', ticket.updatedAt))
      if (ticket.resolution) activity.push(event(assignedTo, 'resolution', ticket.resolution, ticket.updatedAt))
    }
    const comments = ticket.id === 1044
      ? [{ id: 'seed-comment-1044', author: demoUsers.technician, message: 'I am checking the reporting application. Please let IT know if the error occurs again.', createdAt: ticket.updatedAt }]
      : []
    return { ...ticket, assignedTo, comments, activity }
  })
}
let records = seedTickets()
let notifications: TicketNotification[] = [
  { id: 'seed-notification-1046', recipientId: demoUsers.employee.id, ticketId: 1046, title: 'Ticket resolved', message: 'Your request HD-1046, Access to shared folder, has been resolved. Review the resolution notes.', createdAt: date(1), readAt: null },
  { id: 'seed-notification-1048', recipientId: demoUsers.technician.id, ticketId: 1048, title: 'New support request', message: 'Alex Morgan submitted HD-1048, VPN connection keeps dropping.', createdAt: date(0), readAt: null },
]
function notify(recipient: User, ticket: Ticket, title: string, message: string) {
  notifications = [{ id: crypto.randomUUID(), recipientId: recipient.id, ticketId: ticket.id, title, message, createdAt: new Date().toISOString(), readAt: null }, ...notifications]
}

const permitted = (user: User, ticket: Ticket) => user.role === 'technician' || user.id === ticket.reporter.id
const clone = <T,>(value: T): T => structuredClone(value)
function findPermitted(user: User, id: number): Ticket {
  const ticket = records.find(t => t.id === id && permitted(user, t))
  if (!ticket) throw new Error('Ticket not found.')
  return ticket
}
function replace(ticket: Ticket): Ticket {
  records = records.map(t => t.id === ticket.id ? ticket : t)
  return clone(ticket)
}

export async function listTickets(user: User): Promise<Ticket[]> {
  return clone(records.filter(t => permitted(user, t)))
}
export async function getTicket(user: User, id: number): Promise<Ticket> {
  return clone(findPermitted(user, id))
}
export async function createTicket(user: User, input: NewTicket): Promise<Ticket> {
  if (user.role !== 'employee') throw new Error('Only employees can submit support tickets.')
  const error = validateNewTicket(input)
  if (error) throw new Error(error)
  const now = new Date().toISOString()
  const ticket: Ticket = {
    id: Math.max(1000, ...records.map(t => t.id)) + 1,
    title: input.title.trim(), description: input.description.trim(), category: input.category, deviceType: input.deviceType, location: input.location.trim(),
    priority: 'medium', status: 'open', reporter: user, assignedTo: null, createdAt: now, updatedAt: now,
    resolution: '', attachments: input.files.map(file => ({ id: crypto.randomUUID(), name: file.name, url: URL.createObjectURL(file) })),
    comments: [], activity: [event(user, 'created', 'Submitted the support request.', now)],
  }
  records = [{ ...ticket }, ...records]
  notify(demoUsers.technician, ticket, 'New support request', user.name + ' submitted HD-' + ticket.id + ', ' + ticket.title + '.')
  return clone(ticket)
}
export async function updateTicket(user: User, id: number, update: TicketUpdate): Promise<Ticket> {
  if (user.role !== 'technician') throw new Error('Technician access required.')
  const old = findPermitted(user, id)
  if (!['open', 'in_progress', 'resolved'].includes(update.status) || !['low', 'medium', 'high'].includes(update.priority)) {
    throw new Error('Choose a valid status and priority.')
  }
  if (update.assignedToId !== null && update.assignedToId !== demoUsers.technician.id) throw new Error('Choose an available technician.')
  const assignedTo = update.assignedToId === null ? null : demoUsers.technician
  const resolution = update.status === 'resolved' ? update.resolution.trim() : ''
  if (update.status !== 'open' && !assignedTo) throw new Error('Assign a technician before starting or resolving the ticket.')
  if (update.status === 'resolved' && !resolution) throw new Error('Enter a resolution note before resolving this ticket.')
  if (resolution.length > 3000) throw new Error('Resolution notes must not exceed 3000 characters.')
  const now = new Date().toISOString()
  const changes: TicketEvent[] = []
  if (old.assignedTo?.id !== assignedTo?.id) changes.push(event(user, 'assigned', assignedTo ? 'Assigned to ' + assignedTo.name + '.' : 'Removed technician assignment.', now))
  if (old.priority !== update.priority) changes.push(event(user, 'priority', 'Priority changed to ' + update.priority + '.', now))
  if (old.status !== update.status) changes.push(event(user, 'status', 'Status changed from ' + statusLabels[old.status] + ' to ' + statusLabels[update.status] + '.', now))
  if (resolution && resolution !== old.resolution) changes.push(event(user, 'resolution', resolution, now))
  if (!changes.length) return clone(old)
  const ticket = replace({ ...old, status: update.status, priority: update.priority, assignedTo, resolution, updatedAt: now, activity: [...old.activity, ...changes] })
  if (old.status !== 'resolved' && ticket.status === 'resolved') notify(old.reporter, ticket, 'Ticket resolved', 'Your request HD-' + ticket.id + ', ' + ticket.title + ', has been resolved. Review the resolution notes.')
  else if (old.status !== ticket.status) notify(old.reporter, ticket, 'Ticket status updated', 'HD-' + ticket.id + ' is now ' + statusLabels[ticket.status] + '.')
  else if (old.assignedTo?.id !== assignedTo?.id) notify(old.reporter, ticket, 'Ticket assignment updated', assignedTo ? assignedTo.name + ' is assigned to HD-' + ticket.id + '.' : 'HD-' + ticket.id + ' is awaiting assignment.')
  else notify(old.reporter, ticket, 'Ticket updated', 'IT updated HD-' + ticket.id + '.')
  return ticket
}
export async function addComment(user: User, id: number, message: string): Promise<Ticket> {
  const old = findPermitted(user, id)
  const trimmed = message.trim()
  if (!trimmed || trimmed.length > 1000) throw new Error('Write a comment between 1 and 1000 characters.')
  const now = new Date().toISOString()
  const ticket = replace({ ...old, updatedAt: now, comments: [...old.comments, { id: crypto.randomUUID(), author: user, message: trimmed, createdAt: now }], activity: [...old.activity, event(user, 'comment', 'Added a ticket update.', now)] })
  const recipient = user.role === 'technician' ? old.reporter : demoUsers.technician
  notify(recipient, ticket, 'New ticket reply', user.name + ' added an update to HD-' + ticket.id + '.')
  return ticket
}

export async function listNotifications(user: User): Promise<TicketNotification[]> {
  return clone(notifications.filter(n => n.recipientId === user.id))
}
export async function markNotificationRead(user: User, id: string): Promise<void> {
  if (!notifications.some(n => n.id === id && n.recipientId === user.id)) throw new Error('Notification not found.')
  notifications = notifications.map(n => n.id === id && n.recipientId === user.id && !n.readAt ? { ...n, readAt: new Date().toISOString() } : n)
}
export async function markAllNotificationsRead(user: User): Promise<void> {
  notifications = notifications.map(n => n.recipientId === user.id && !n.readAt ? { ...n, readAt: new Date().toISOString() } : n)
}
