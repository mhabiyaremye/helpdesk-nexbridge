export type Role = 'employee' | 'technician' | 'administrator'
export type TicketStatus = 'open' | 'in_progress' | 'resolved'
export type Priority = 'low' | 'medium' | 'high'
export const categories = ['Hardware', 'Software', 'Network', 'Account Access', 'CCTV', 'Attendance / Access Control', 'Telephony', 'Other'] as const
export type Category = typeof categories[number]
export const deviceTypes = ['Windows laptop', 'MacBook', 'Desktop workstation', 'iPhone', 'Android phone', 'iPad / tablet', 'Printer / scanner', 'TV / monitor', 'CCTV camera / NVR', 'Fingerprint / attendance device', 'Network equipment', 'Software / account', 'Other'] as const
export type DeviceType = typeof deviceTypes[number]

export interface User { id: number; name: string; email: string; role: Role }
export interface Attachment { id: string; name: string; url: string }
export interface TicketComment { id: string; author: User; message: string; createdAt: string }
export interface TicketEvent { id: string; author: User; message: string; createdAt: string; kind: 'created' | 'assigned' | 'status' | 'priority' | 'resolution' | 'comment' }
export interface Ticket {
  id: number
  title: string
  description: string
  category: Category
  deviceType: DeviceType
  location: string
  status: TicketStatus
  priority: Priority
  reporter: User
  assignedTo: User | null
  createdAt: string
  updatedAt: string
  resolution: string
  attachments: Attachment[]
  comments: TicketComment[]
  activity: TicketEvent[]
}
export interface NewTicket { title: string; description: string; category: Category; deviceType: DeviceType; location: string; files: File[] }
export interface TicketUpdate { status: TicketStatus; priority: Priority; assignedToId: number | null; resolution: string }

export const statusLabels: Record<TicketStatus, string> = {
  open: 'Open', in_progress: 'In progress', resolved: 'Resolved',
}

export interface TicketNotification { id: string; recipientId: number; ticketId: number; title: string; message: string; createdAt: string; readAt: string | null }

export type AccountStatus = 'pending' | 'approved' | 'rejected' | 'disabled'
export type AccountAction = 'approve' | 'reject' | 'disable' | 'enable' | 'activation' | 'recovery' | 'reconsider'
export type EmployeeAccount = { id: number; name: string; email: string; status: AccountStatus; activated: boolean; createdAt: string; updatedAt: string; recoveryRequestedAt: string | null }
export type AccountActivity = { id: string; action: string; reason: string; details: Record<string, unknown>; createdAt: string; actorName: string | null; actorEmail: string | null }
export type ITMember = { id: number; name: string; email: string; role: Exclude<Role, 'employee'>; active: boolean; createdAt: string }
export type AuditEvent = { id: string; action: string; reason: string; details: Record<string, unknown>; createdAt: string; actorId: number | null; actorName: string | null; actorEmail: string | null; targetId: number; targetName: string; targetEmail: string }
export type AuditReport = { items: AuditEvent[]; limit: number; offset: number }
export type AccountActionResult = { message: string; link?: { url: string; expiresAt: string } }
