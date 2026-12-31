import type { User, Ticket, TicketUpdate, NewTicket, TicketNotification, EmployeeAccount, AccountAction, AccountActivity, AccountActionResult, AuditReport, ITMember, Role } from '@/types/domain'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.name = 'ApiError'; this.status = status }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  const response = await fetch('/api' + path, { ...init, headers, credentials: 'same-origin' })
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    if (response.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('helpdesk-session-expired'))
    throw new ApiError(response.status, payload?.error || 'Unable to complete the request. Please try again.')
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })
export const authApi = {
  register: (name: string, email: string) => request<{message: string}>('/auth/register',json('POST',{name,email})),
  changePassword: (currentPassword: string,password: string) => request<{message: string}>('/auth/change-password',json('POST',{currentPassword,password})),
  me: () => request<User>('/auth/me'),
  login: (email: string, password: string) => request<User>('/auth/login', json('POST', { email, password })),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  forgot: (email: string) => request<{message: string}>('/auth/forgot-password', json('POST',{email})),
  reset: (token: string, password: string) => request<{message: string}>('/auth/reset-password', json('POST',{token,password})),
  activate: (token: string, password: string) => request<{message: string}>('/auth/activate', json('POST',{token,password})),
}
export const listTickets = (_user: User) => { void _user; return request<Ticket[]>('/tickets') }
export const getTicket = (_user: User, id: number) => { void _user; return request<Ticket>('/tickets/'+id) }
export const createTicket = (_user: User, input: NewTicket) => {
  void _user
  const form = new FormData()
  form.set('title',input.title)
  form.set('description',input.description)
  form.set('category',input.category)
  form.set('deviceType',input.deviceType)
  form.set('location',input.location)
  input.files.forEach(f=>form.append('files',f))
  return request<Ticket>('/tickets',{method:'POST',body:form})
}
export const updateTicket = (_user: User,id: number,input: TicketUpdate) => { void _user; return request<Ticket>('/tickets/'+id,json('PATCH',input)) }
export const addComment = (_user: User,id: number,message: string) => { void _user; return request<Ticket>('/tickets/'+id+'/comments',json('POST',{message})) }
export const listTechnicians = () => request<User[]>('/technicians')
export const listNotifications = (_user: User) => { void _user; return request<TicketNotification[]>('/notifications') }
export const markNotificationRead = (_user: User,id: string) => { void _user; return request<void>('/notifications/'+encodeURIComponent(id)+'/read',{method:'PATCH'}) }
export const markAllNotificationsRead = (_user: User) => { void _user; return request<void>('/notifications/read-all',{method:'PATCH'}) }

export const accountApi = {
  list: () => request<EmployeeAccount[]>('/accounts'),
  activity: (id:number) => request<AccountActivity[]>('/accounts/'+id+'/activity'),
  action: (id:number,action:AccountAction,identityVerified:boolean,reason='') => request<AccountActionResult>('/accounts/'+id+'/action',json('POST',{action,identityVerified,reason})),
  audit: (filters: URLSearchParams) => request<AuditReport>('/audit?'+filters.toString()),
  itMembers: () => request<ITMember[]>('/it-members'),
  setRole: (id:number,role:Exclude<Role,'employee'>,reason:string) => request<{message:string;member:{id:number;role:Exclude<Role,'employee'>}}>('/it-members/'+id+'/role',json('PATCH',{role,reason})),
}
