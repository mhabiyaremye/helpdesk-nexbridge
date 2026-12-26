import type { Ticket, User, NewTicket, TicketUpdate } from '@/types/domain'

export const demoUsers: Record<User['role'], User> = {
  employee: { id: 1, name: 'Alex Morgan', email: 'employee@example.test', role: 'employee' },
  technician: { id: 2, name: 'Jordan Lee', email: 'technician@example.test', role: 'technician' },
}
const other: User = { id: 3, name: 'Sam Taylor', email: 'sam@example.test', role: 'employee' }
const date = (days: number) => new Date(Date.now() - days * 86400000).toISOString()
let records: Ticket[] = [
  { id: 1048, title: 'VPN connection keeps dropping', description: 'The VPN disconnects when I open the reporting application. Restarting the client did not resolve the issue.', category: 'Network', status: 'open', priority: 'high', reporter: demoUsers.employee, createdAt: date(0), updatedAt: date(0), resolution: '', attachments: [] },
  { id: 1047, title: 'Unable to scan to workstation', description: 'The shared printer prints normally, but scanning to the workstation fails.', category: 'Hardware', status: 'in_progress', priority: 'medium', reporter: other, createdAt: date(1), updatedAt: date(0), resolution: '', attachments: [] },
  { id: 1046, title: 'Access to shared folder', description: 'I cannot access the training folder.', category: 'Account Access', status: 'resolved', priority: 'low', reporter: demoUsers.employee, createdAt: date(2), updatedAt: date(1), resolution: 'The technician confirmed the correct access permissions.', attachments: [] },
  { id: 1045, title: 'Meeting room display not detected', description: 'The display does not detect the laptop input.', category: 'Hardware', status: 'open', priority: 'medium', reporter: other, createdAt: date(3), updatedAt: date(3), resolution: '', attachments: [] },
  { id: 1044, title: 'Reporting application crashes', description: 'The application closes while opening reports.', category: 'Software', status: 'in_progress', priority: 'high', reporter: demoUsers.employee, createdAt: date(4), updatedAt: date(2), resolution: '', attachments: [] },
  { id: 1043, title: 'Camera feed unavailable', description: 'One demonstration monitor shows no camera feed.', category: 'CCTV', status: 'resolved', priority: 'medium', reporter: other, createdAt: date(5), updatedAt: date(4), resolution: 'Input connection checked and restored.', attachments: [] },
]

const permitted = (user: User, ticket: Ticket) => user.role === 'technician' || user.id === ticket.reporter.id

export async function listTickets(user: User): Promise<Ticket[]> {
  return records.filter(t => permitted(user, t)).map(t => ({ ...t }))
}
export async function getTicket(user: User, id: number): Promise<Ticket> {
  const ticket = records.find(t => t.id === id && permitted(user, t))
  if (!ticket) throw new Error('Ticket not found.')
  return { ...ticket }
}
export async function createTicket(user: User, input: NewTicket): Promise<Ticket> {
  const now = new Date().toISOString()
  const ticket: Ticket = {
    id: Math.max(1000, ...records.map(t => t.id)) + 1,
    title: input.title.trim(), description: input.description.trim(), category: input.category,
    priority: 'medium', status: 'open', reporter: user, createdAt: now, updatedAt: now,
    resolution: '', attachments: input.files.map(file => ({ id: crypto.randomUUID(), name: file.name, url: URL.createObjectURL(file) })),
  }
  records = [ticket, ...records]
  return ticket
}
export async function updateTicket(user: User, id: number, update: TicketUpdate): Promise<Ticket> {
  if (user.role !== 'technician') throw new Error('Technician access required.')
  const old = records.find(t => t.id === id)
  if (!old) throw new Error('Ticket not found.')
  if (update.status === 'resolved' && !update.resolution.trim()) throw new Error('Enter a resolution note before resolving this ticket.')
  const ticket = { ...old, ...update, resolution: update.resolution.trim(), updatedAt: new Date().toISOString() }
  records = records.map(t => t.id === id ? ticket : t)
  return ticket
}
