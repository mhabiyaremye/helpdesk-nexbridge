import { Route, Routes, Navigate } from 'react-router'
import Workspace from '@/layouts/Workspace'
import AuthPage from '@/pages/AuthPage'
import Dashboard from '@/pages/Dashboard'
import Tickets from '@/pages/Tickets'
import NewTicket from '@/pages/NewTicket'
import TicketDetail from '@/pages/TicketDetail'
import Notifications from '@/pages/Notifications'
export default function App() {
  return <Routes>
    <Route path="/" element={<Navigate to="/login" replace/>}/>
    <Route path="/login" element={<AuthPage key="login" mode="login"/>}/>
    <Route path="/activate" element={<AuthPage key="activate" mode="activate"/>}/>
    <Route path="/forgot-password" element={<AuthPage key="forgot" mode="forgot"/>}/>
    <Route path="/reset-password" element={<AuthPage key="reset" mode="reset"/>}/>
    <Route element={<Workspace/>}>
      <Route path="/dashboard" element={<Dashboard/>}/>
      <Route path="/tickets" element={<Tickets/>}/>
      <Route path="/tickets/new" element={<NewTicket/>}/>
      <Route path="/tickets/:id" element={<TicketDetail/>}/>
      <Route path="/notifications" element={<Notifications/>}/>
    </Route>
    <Route path="*" element={<Navigate to="/login" replace/>}/>
  </Routes>
}
