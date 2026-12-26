export type Role = 'employee' | 'technician'
export type TicketStatus = 'open' | 'in_progress' | 'resolved'
export type Priority = 'low' | 'medium' | 'high'
export const categories = ['Hardware', 'Software', 'Network', 'Account Access', 'CCTV', 'Other'] as const
export type Category = typeof categories[number]

export interface User { id: number; name: string; email: string; role: Role }
export interface Attachment { id: string; name: string; url: string }
export interface Ticket {
  id: number
  title: string
  description: string
  category: Category
  status: TicketStatus
  priority: Priority
  reporter: User
  createdAt: string
  updatedAt: string
  resolution: string
  attachments: Attachment[]
}
export interface NewTicket { title: string; description: string; category: Category; files: File[] }
export interface TicketUpdate { status: TicketStatus; priority: Priority; resolution: string }

export const statusLabels: Record<TicketStatus, string> = {
  open: 'Open', in_progress: 'In progress', resolved: 'Resolved',
}
