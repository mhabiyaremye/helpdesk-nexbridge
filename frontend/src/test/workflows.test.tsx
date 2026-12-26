import { describe, it, expect } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '@/context/AuthProvider'
import { AuthContext } from '@/context/auth'
import { demoUsers } from '@/services/demo-tickets'
import App from '@/App'

function setup() {
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}})
  render(<MemoryRouter initialEntries={['/login']}><QueryClientProvider client={client}><AuthProvider><App/></AuthProvider></QueryClientProvider></MemoryRouter>)
  return userEvent.setup({ delay: null })
}
describe('frontend demo journeys',()=>{
  it('shows distinct employee and technician dashboards and link-driven filters', async()=>{
    const user=setup()
    await user.click(screen.getByRole('button',{name:'Employee demo'}))
    expect(await screen.findByRole('heading',{name:'My active requests'})).toBeInTheDocument()
    expect(screen.queryByRole('heading',{name:'Priority work queue'})).not.toBeInTheDocument()
    await user.click(screen.getByRole('link',{name:/Awaiting support/}))
    expect(screen.getByRole('button',{name:/^Open \d+$/})).toHaveAttribute('aria-pressed','true')
    expect(screen.queryByText('Meeting room display not detected')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button',{name:'Switch to technician demo'}))
    expect(await screen.findByRole('heading',{name:'Priority work queue'})).toBeInTheDocument()
    expect(screen.queryByRole('heading',{name:'My active requests'})).not.toBeInTheDocument()
    expect(screen.queryByRole('link',{name:'New ticket'})).not.toBeInTheDocument()
    await user.click(screen.getByRole('link',{name:/High priority/}))
    expect(screen.getByRole('button',{name:/^Unresolved/})).toHaveAttribute('aria-pressed','true')
    expect(screen.getByLabelText('Filter by priority')).toHaveValue('high')
    expect(screen.queryByRole('link',{name:'New ticket'})).not.toBeInTheDocument()
  })
  it('blocks direct technician access to the employee submission route', async()=>{
    const client = new QueryClient({defaultOptions:{queries:{retry:false}}})
    render(<MemoryRouter initialEntries={['/tickets/new']}><QueryClientProvider client={client}><AuthContext.Provider value={{user:demoUsers.technician,enterDemo:()=>{},signOut:()=>{}}}><App/></AuthContext.Provider></QueryClientProvider></MemoryRouter>)
    expect(await screen.findByRole('heading',{name:'All tickets'})).toBeInTheDocument()
    expect(screen.queryByRole('heading',{name:'Submit a support ticket'})).not.toBeInTheDocument()
  })
  it('shows authentication without pretending that a reset email was sent', async()=>{
    const user=setup()
    await user.click(screen.getByRole('link',{name:'Forgot password?'}))
    fireEvent.change(screen.getByLabelText('Email address'),{target:{value:'demo@example.test'}})
    await user.click(screen.getByRole('button',{name:'Request reset link'}))
    expect(await screen.findByRole('status')).toHaveTextContent('No credentials were sent')
  })
  it('lets the employee create a classified ticket and view its details',async()=>{
    const user=setup()
    await user.click(screen.getByRole('button',{name:'Employee demo'}))
    expect(await screen.findByRole('heading',{name:'Welcome, Alex'})).toBeInTheDocument()
    await user.click(within(screen.getByRole('navigation',{name:'Main navigation'})).getByRole('link',{name:'New ticket'}))
    await user.selectOptions(screen.getByLabelText('Device or service *'),'MacBook')
    await user.selectOptions(screen.getByLabelText('Issue category *'),'Hardware')
    fireEvent.change(screen.getByLabelText('Issue title *'),{target:{value:'Keyboard test issue'}})
    fireEvent.change(screen.getByLabelText('Description *'),{target:{value:'Key does not respond.'}})
    await user.click(screen.getByRole('button',{name:'Submit ticket'}))
    expect(await screen.findByRole('heading',{name:'Keyboard test issue'})).toBeInTheDocument()
    expect(screen.getByText('MacBook')).toBeInTheDocument()
    expect(screen.queryByRole('heading',{name:'Manage ticket'})).not.toBeInTheDocument()
  })
  it('takes an employee ticket through technician assignment, resolution and notification back to the employee', async()=>{
    const user=setup()
    await user.click(screen.getByRole('button',{name:'Employee demo'}))
    await user.click(within(screen.getByRole('navigation',{name:'Main navigation'})).getByRole('link',{name:'New ticket'}))
    await user.selectOptions(screen.getByLabelText('Device or service *'),'iPhone')
    await user.selectOptions(screen.getByLabelText('Issue category *'),'Telephony')
    fireEvent.change(screen.getByLabelText('Location / department (optional)'),{target:{value:'Admin room'}})
    fireEvent.change(screen.getByLabelText('Issue title *'),{target:{value:'Demo iPhone calling issue'}})
    fireEvent.change(screen.getByLabelText('Description *'),{target:{value:'Calls fail to connect.'}})
    await user.click(screen.getByRole('button',{name:'Submit ticket'}))
    expect(await screen.findByRole('heading',{name:'Demo iPhone calling issue'})).toBeInTheDocument()
    await user.click(screen.getByRole('button',{name:'Switch to technician demo'}))
    await user.click(screen.getByRole('link',{name:'All tickets'}))
    await user.selectOptions(screen.getByLabelText('Filter by device'),'iPhone')
    await user.click(await screen.findByRole('link',{name:'Demo iPhone calling issue'}))
    await user.selectOptions(await screen.findByLabelText('Assigned technician'),String(demoUsers.technician.id))
    await user.selectOptions(screen.getByLabelText('Status'),'in_progress')
    await user.click(screen.getByRole('button',{name:'Save changes'}))
    expect(await screen.findByText('Demo ticket updated.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Add a ticket update'),{target:{value:'Checking the phone settings.'}})
    await user.click(screen.getByRole('button',{name:'Post update'}))
    expect(await screen.findByText('Checking the phone settings.')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Status'),'resolved')
    fireEvent.change(screen.getByLabelText('Resolution notes'),{target:{value:'Restored the calling configuration.'}})
    await user.click(screen.getByRole('button',{name:'Save changes'}))
    expect(await screen.findByText('This ticket is resolved')).toBeInTheDocument()
    await user.click(screen.getByRole('button',{name:'Switch to employee demo'}))
    await user.click(await screen.findByRole('link',{name:/Notifications,.*unread/}))
    await screen.findAllByText('Ticket resolved')
    const notice = screen.getByText(/Your request HD-\d+, Demo iPhone calling issue, has been resolved/).closest('li')!
    await user.click(within(notice).getByRole('link',{name:/View ticket HD-/}))
    expect(await screen.findByText('This ticket is resolved')).toBeInTheDocument()
    expect(screen.getAllByText('Restored the calling configuration.').length).toBeGreaterThan(0)
    expect(screen.queryByRole('heading',{name:'Manage ticket'})).not.toBeInTheDocument()
    expect(screen.getByText('Checking the phone settings.')).toBeInTheDocument()
  })
})
