import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '@/context/AuthProvider'
import App from '@/App'

function setup() {
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}})
  render(<MemoryRouter initialEntries={['/login']}><QueryClientProvider client={client}><AuthProvider><App/></AuthProvider></QueryClientProvider></MemoryRouter>)
  return userEvent.setup()
}
describe('frontend demo journeys',()=>{
  it('shows authentication without pretending that a reset email was sent', async()=>{
    const user=setup()
    await user.click(screen.getByRole('link',{name:'Forgot password?'}))
    await user.type(screen.getByLabelText('Email address'),'demo@example.test')
    await user.click(screen.getByRole('button',{name:'Request reset link'}))
    expect(await screen.findByRole('status')).toHaveTextContent('No credentials were sent')
  })
  it('lets the employee create a ticket and view its details',async()=>{
    const user=setup()
    await user.click(screen.getByRole('button',{name:'Employee demo'}))
    expect(await screen.findByRole('heading',{name:'Welcome, Alex'})).toBeInTheDocument()
    await user.click(within(screen.getByRole('navigation',{name:'Main navigation'})).getByRole('link',{name:'New ticket'}))
    await user.type(screen.getByLabelText('Issue title *'),'Keyboard test issue')
    await user.type(screen.getByLabelText('Description *'),'Key does not respond.')
    await user.click(screen.getByRole('button',{name:'Submit ticket'}))
    expect(await screen.findByRole('heading',{name:'Keyboard test issue'})).toBeInTheDocument()
    expect(screen.queryByRole('heading',{name:'Manage ticket'})).not.toBeInTheDocument()
  })
  it('allows technicians to filter and resolve tickets',async()=>{
    const user=setup()
    await user.click(screen.getByRole('button',{name:'Technician demo'}))
    await user.click(screen.getByRole('link',{name:'All tickets'}))
    await user.type(screen.getByRole('textbox',{name:'Search tickets'}),'VPN connection')
    await user.click(await screen.findByRole('link',{name:'VPN connection keeps dropping'}))
    await user.selectOptions(await screen.findByLabelText('Status'),'resolved')
    await user.type(screen.getByLabelText('Resolution notes'),'Updated demo configuration.')
    await user.click(screen.getByRole('button',{name:'Save changes'}))
    expect(await screen.findByRole('status')).toHaveTextContent('Demo ticket updated')
    expect(screen.getByText('Updated demo configuration.',{selector:'p'})).toBeInTheDocument()
  })
})
