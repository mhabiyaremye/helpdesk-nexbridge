import { describe, expect, it } from 'vitest'
import { addComment, createTicket, demoUsers, getTicket, listNotifications, listTickets, markNotificationRead, updateTicket } from '@/services/demo-tickets'
import type { NewTicket } from '@/types/domain'
import { validateAttachments, maxAttachmentBytes } from '@/lib/ticket-validation'

const input: NewTicket = { title: 'Test printer', description: 'Test description', category: 'Hardware', deviceType: 'Printer / scanner', location: 'Demo office', files: [] }

describe('role boundaries and workflow rules in the mock service',()=>{
  it('rejects technician submissions and validates employee input', async()=>{
    await expect(createTicket(demoUsers.technician,input)).rejects.toThrow('Only employees')
    await expect(createTicket(demoUsers.employee,{...input,title:'   '})).rejects.toThrow('title and description')
  })
  it('scopes ticket and comment reads and rejects employee management',async()=>{
    const employee = await listTickets(demoUsers.employee)
    const technician = await listTickets(demoUsers.technician)
    expect(employee.every(t=>t.reporter.id===demoUsers.employee.id)).toBe(true)
    expect(technician.length).toBeGreaterThan(employee.length)
    await expect(getTicket(demoUsers.employee,1047)).rejects.toThrow('Ticket not found')
    await expect(addComment(demoUsers.employee,1047,'Not authorized')).rejects.toThrow('Ticket not found')
    await expect(updateTicket(demoUsers.employee,1048,{status:'open',priority:'low',assignedToId:null,resolution:''})).rejects.toThrow('Technician access')
  })
  it('requires assignment and resolution notes, and only notifies the reporter once for resolution',async()=>{
    const t=await createTicket(demoUsers.employee,input)
    await expect(updateTicket(demoUsers.technician,t.id,{status:'in_progress',priority:'medium',assignedToId:null,resolution:''})).rejects.toThrow('Assign a technician')
    await expect(updateTicket(demoUsers.technician,t.id,{status:'resolved',priority:'medium',assignedToId:2,resolution:'  '})).rejects.toThrow('resolution note')
    const update={status:'resolved' as const,priority:'medium' as const,assignedToId:2,resolution:'Test work completed.'}
    const updated=await updateTicket(demoUsers.technician,t.id,update)
    await updateTicket(demoUsers.technician,t.id,update)
    expect(updated.activity.some(e=>e.kind==='status')).toBe(true)
    const notices=(await listNotifications(demoUsers.employee)).filter(n=>n.ticketId===t.id && n.title==='Ticket resolved')
    expect(notices).toHaveLength(1)
    await expect(markNotificationRead(demoUsers.technician,notices[0].id)).rejects.toThrow('Notification not found')
    await markNotificationRead(demoUsers.employee,notices[0].id)
    expect((await listNotifications(demoUsers.employee)).find(n=>n.id===notices[0].id)?.readAt).not.toBeNull()
  })
  it('rejects invalid image types, oversized and zero-length images',()=>{
    expect(validateAttachments([new File(['abc'],'example.txt',{type:'text/plain'})])).toMatch(/PNG/)
    expect(validateAttachments([new File([new Uint8Array(maxAttachmentBytes+1)],'screen.png',{type:'image/png'})])).toMatch(/5 MB/)
    expect(validateAttachments([new File([],'empty.png',{type:'image/png'})])).toMatch(/non-empty/)
    expect(validateAttachments([new File(['image'],'screen.png',{type:'image/png'})])).toBeNull()
  })
})
