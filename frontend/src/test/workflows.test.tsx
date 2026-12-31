import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '@/context/AuthProvider'
import App from '@/App'
import type { Ticket, User, TicketNotification, EmployeeAccount } from '@/types/domain'

const employee:User={id:1,name:'Alex Test',email:'employee@example.test',role:'employee'}
const technician:User={id:2,name:'Jordan Test',email:'tech@example.test',role:'technician'}
const administrator:User={id:3,name:'Morgan Admin',email:'admin@example.test',role:'administrator'}
const credit='Habiyaremye Mustakim'
const now='2026-12-26T12:00:00Z'
function setup(initial='/login', existing:User|null=null) {
  let account=existing
  let ticket:Ticket={id:1001,title:'Admin room TV feed',description:'The display has no CCTV picture.',category:'CCTV',deviceType:'TV / monitor',location:'Admin room',status:'open',priority:'medium',reporter:employee,assignedTo:null,createdAt:now,updatedAt:now,resolution:'',attachments:[],comments:[],activity:[]}
  const notifications:TicketNotification[]=[{id:'notice-1',recipientId:employee.id,ticketId:ticket.id,title:'Ticket resolved',message:'Review the resolution notes.',createdAt:now,readAt:null}]
  let employeeAccount:EmployeeAccount={id:5,name:'Pending Test User',email:'pending@example.test',status:'pending',activated:false,createdAt:now,updatedAt:now,recoveryRequestedAt:null}
  const mock=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const path=String(input)
    const method=init?.method||'GET'
    const body=typeof init?.body==='string'?JSON.parse(init.body):null
    const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}})
    if(path==='/api/auth/me')return account?json(account):json({error:'Sign in'},401)
    if(path==='/api/auth/login'){account=body.email===technician.email?technician:body.email===administrator.email?administrator:employee;return json(account)}
    if(path==='/api/auth/logout'){account=null;return new Response(null,{status:204})}
    if(path==='/api/auth/forgot-password')return json({message:'If eligible, your recovery request was recorded. Contact IT.'},202)
    if(path==='/api/auth/register')return json({message:'If this address is eligible, IT will review the request.'},202)
    if(path==='/api/auth/change-password'){account=null;return json({message:'Password changed. Sign in with your new password.'})}
    if(path==='/api/auth/activate')return json({message:'Account activated. Sign in with your new password.'})
    if(!account)return json({error:'Sign in'},401)
    if(path==='/api/accounts')return json([employeeAccount])
    if(path==='/api/accounts/5/activity')return json([{id:'1',action:'registered',createdAt:now,actorName:null}])
    if(path==='/api/accounts/5/action'){employeeAccount={...employeeAccount,status:'approved'};return json({message:'Account action completed.',link:{url:'https://example.test/activate#token=sample',expiresAt:now}})}
    if(path==='/api/technicians')return json([technician])
    if(path==='/api/tickets'&&method==='GET')return json([ticket])
    if(path==='/api/tickets'&&method==='POST'){
      const f=init?.body as FormData
      ticket={...ticket,id:1002,title:String(f.get('title')),description:String(f.get('description')),deviceType:f.get('deviceType') as Ticket['deviceType'],category:f.get('category') as Ticket['category'],location:String(f.get('location'))}
      return json(ticket,201)
    }
    if(path==='/api/tickets/'+ticket.id&&method==='PATCH'){
      ticket={...ticket,status:body.status,priority:body.priority,assignedTo:body.assignedToId?technician:null,resolution:body.resolution}
      return json(ticket)
    }
    if(path==='/api/tickets/'+ticket.id)return json(ticket)
    if(path==='/api/notifications')return json(notifications)
    if(path==='/api/notifications/notice-1/read'){notifications[0].readAt=now;return new Response(null,{status:204})}
    return json({error:'Unknown endpoint'},404)
  })
  vi.stubGlobal('fetch',mock)
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}})
  render(<MemoryRouter initialEntries={[initial]}><QueryClientProvider client={client}><AuthProvider><App/></AuthProvider></QueryClientProvider></MemoryRouter>)
  return {user:userEvent.setup({delay:null}),mock}
}
afterEach(()=>vi.unstubAllGlobals())
describe('authenticated HelpDesk interface',()=>{
  it('signs in and shows employee workspace and credit, without demo controls',async()=>{
    const {user,mock}=setup()
    expect(await screen.findByRole('heading',{name:'Welcome back'})).toBeInTheDocument()
    expect(screen.getByText(credit)).toBeInTheDocument()
    expect(screen.queryByText(/demo/i)).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Email address'),{target:{value:employee.email}})
    fireEvent.change(screen.getByLabelText('Password'),{target:{value:'test-only-passphrase'}})
    await user.click(screen.getByRole('button',{name:'Sign in'}))
    expect(await screen.findByRole('heading',{name:'Welcome, Alex'})).toBeInTheDocument()
    expect(screen.getByText(credit)).toBeInTheDocument()
    expect(screen.queryByRole('button',{name:/switch to/i})).not.toBeInTheDocument()
    expect(mock).toHaveBeenCalledWith('/api/auth/login',expect.objectContaining({method:'POST'}))
    await user.click(screen.getByRole('button',{name:'Sign out'}))
    expect(await screen.findByRole('heading',{name:'Welcome back'})).toBeInTheDocument()
  })
  it('blocks technician submission route and hides ticket creation',async()=>{
    const {user}=setup('/tickets/new',technician)
    expect(await screen.findByRole('heading',{name:'All tickets'})).toBeInTheDocument()
    expect(screen.queryByRole('link',{name:'New ticket'})).not.toBeInTheDocument()
    expect(screen.getByText(credit)).toBeInTheDocument()
    await user.click(await screen.findByRole('link',{name:'Admin room TV feed'}))
    expect(await screen.findByRole('heading',{name:'Manage ticket'})).toBeInTheDocument()
    await screen.findByRole('option',{name:'Jordan Test (me)'})
    expect(screen.getByText(credit)).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Assigned technician'),'2')
    await user.selectOptions(screen.getByLabelText('Status'),'resolved')
    fireEvent.change(screen.getByLabelText('Resolution notes'),{target:{value:'Restored camera feed.'}})
    await user.click(screen.getByRole('button',{name:'Save changes'}))
    expect(await screen.findByText('This ticket is resolved')).toBeInTheDocument()
  })
  it('submits a real multipart request as the employee',async()=>{
    const {user,mock}=setup('/tickets/new',employee)
    expect(await screen.findByRole('heading',{name:'Submit a support ticket'})).toBeInTheDocument()
    expect(screen.getByText(credit)).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Device or service *'),'MacBook')
    await user.selectOptions(screen.getByLabelText('Issue category *'),'Hardware')
    fireEvent.change(screen.getByLabelText('Issue title *'),{target:{value:'Keyboard not responding'}})
    fireEvent.change(screen.getByLabelText('Description *'),{target:{value:'Keys are not responding.'}})
    await user.click(screen.getByRole('button',{name:'Submit ticket'}))
    expect(await screen.findByRole('heading',{name:'Keyboard not responding'})).toBeInTheDocument()
    const call=mock.mock.calls.find(c=>c[0]==='/api/tickets'&&c[1]?.method==='POST')
    expect(call?.[1]?.body).toBeInstanceOf(FormData)
    expect(screen.queryByRole('heading',{name:'Manage ticket'})).not.toBeInTheDocument()
  })
  it('requests recovery using the real API contract',async()=>{
    const {user,mock}=setup('/forgot-password')
    expect(await screen.findByRole('heading',{name:'Forgot your password?'})).toBeInTheDocument()
    expect(screen.getByText(credit)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Email address'),{target:{value:employee.email}})
    await user.click(screen.getByRole('button',{name:'Request recovery'}))
    expect(await screen.findByRole('status')).toHaveTextContent('If eligible')
    expect(mock).toHaveBeenCalledWith('/api/auth/forgot-password',expect.objectContaining({method:'POST'}))
  })
  it('shows scoped notifications and marks a notice read',async()=>{
    const {user}=setup('/notifications',employee)
    expect(await screen.findByRole('heading',{name:'Notifications'})).toBeInTheDocument()
    expect(screen.getByText(credit)).toBeInTheDocument()
    const notice=(await screen.findByText('Ticket resolved')).closest('li')!
    await user.click(within(notice).getByRole('button',{name:/Mark notification/}))
    expect(await screen.findByText(/0 unread ·/)).toBeInTheDocument()
  })
  it('lets an employee request an account without a client-selected role or password',async()=>{
    const {user,mock}=setup()
    await user.click(await screen.findByRole('link',{name:'Create an account'}))
    expect(await screen.findByRole('heading',{name:'Create an account'})).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Full name'),{target:{value:'Pilot employee'}})
    fireEvent.change(screen.getByLabelText('Email address'),{target:{value:'pilot@example.test'}})
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button',{name:'Submit request'}))
    expect(await screen.findByRole('status')).toHaveTextContent('IT will review')
    const call=mock.mock.calls.find(c=>c[0]==='/api/auth/register')
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({name:'Pilot employee',email:'pilot@example.test'})
  })
  it('requires administrator identity verification before generating a private activation link',async()=>{
    const {user,mock}=setup('/accounts',administrator)
    expect(await screen.findByRole('heading',{name:'Employee accounts'})).toBeInTheDocument()
    await user.click(await screen.findByRole('button',{name:/Pending Test User/}))
    await user.selectOptions(screen.getByLabelText('Account action'),'approve')
    const submit=screen.getByRole('button',{name:'Approve and issue activation link'})
    expect(submit).toBeDisabled()
    await user.click(screen.getByRole('checkbox',{name:/I verified/}))
    await user.click(submit)
    expect(await screen.findByLabelText('Private activation or recovery link')).toHaveValue('https://example.test/activate#token=sample')
    expect(mock).toHaveBeenCalledWith('/api/accounts/5/action',expect.objectContaining({method:'POST'}))
    expect(screen.getByText(credit)).toBeInTheDocument()
  })
  it('technician cannot navigate to employee account administration or see privileged links',async()=>{
    const {mock}=setup('/accounts',technician)
    expect(await screen.findByRole('heading',{name:'Welcome, Jordan'})).toBeInTheDocument()
    expect(screen.queryByRole('link',{name:'Employee accounts'})).not.toBeInTheDocument()
    expect(screen.queryByRole('link',{name:'Audit report'})).not.toBeInTheDocument()
    expect(mock.mock.calls.some(c=>c[0]==='/api/accounts')).toBe(false)
    expect(mock.mock.calls.some(c=>c[0]==='/api/audit')).toBe(false)
  })
  it('employee cannot navigate to account administration directly',async()=>{
    const {mock}=setup('/accounts',employee)
    expect(await screen.findByRole('heading',{name:'Welcome, Alex'})).toBeInTheDocument()
    expect(screen.queryByRole('link',{name:'Employee accounts'})).not.toBeInTheDocument()
    expect(mock.mock.calls.some(c=>c[0]==='/api/accounts')).toBe(false)
  })
  it('changes a password and returns the user to sign in',async()=>{
    const {user,mock}=setup('/profile',employee)
    expect(await screen.findByRole('heading',{name:'My account'})).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Current password'),{target:{value:'previous-passphrase'}})
    fireEvent.change(screen.getByLabelText('New password',{exact:true}),{target:{value:'new-passphrase-123'}})
    fireEvent.change(screen.getByLabelText('Confirm new password'),{target:{value:'new-passphrase-123'}})
    await user.click(screen.getByRole('button',{name:'Change password'}))
    expect(await screen.findByRole('heading',{name:'Welcome back'})).toBeInTheDocument()
    expect(mock).toHaveBeenCalledWith('/api/auth/change-password',expect.objectContaining({method:'POST'}))
  })
})
