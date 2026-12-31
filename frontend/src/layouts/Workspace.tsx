import { useState } from 'react'
import { NavLink, Outlet, Navigate, useNavigate } from 'react-router'
import { LayoutDashboard, Ticket, PlusCircle, LogOut, Menu, X, LifeBuoy, ChevronRight, Bell, UsersRound, UserRound, History, ShieldCheck } from 'lucide-react'
import { useAuth } from '@/context/auth'
import DeveloperFooter from "@/components/DeveloperFooter"
import NotificationLink from '@/components/NotificationLink'
import logo from '@/assets/nexbridge-logo.webp'

export default function Workspace() {
  const { user, loading, signOut } = useAuth()
  const navigate = useNavigate()
  const [menu, setMenu] = useState(false)
  const [logoutError,setLogoutError]=useState("")
  if (loading) return <div className="auth-loading"><p role="status">Checking your session…</p><DeveloperFooter/></div>
  if (!user) return <Navigate to="/login" replace />
  const technician = user.role !== 'employee'
  const administrator = user.role === 'administrator'
  const roleLabel = administrator ? 'IT Administrator' : technician ? 'IT Technician' : 'Employee'
  const nav = [
    { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
    { to: '/tickets', label: technician ? 'All tickets' : 'My tickets', icon: Ticket },
    ...(!technician ? [{ to: '/tickets/new', label: 'New ticket', icon: PlusCircle }] : []),
    { to: '/notifications', label: 'Notifications', icon: Bell },
    ...(administrator ? [{ to: '/accounts', label: 'Employee accounts', icon: UsersRound }, { to: '/audit', label: 'Audit report', icon: History }] : []),
    ...(administrator ? [{ to: '/it-members', label: 'IT team access', icon: ShieldCheck }] : []),
    { to: '/profile', label: 'My account', icon: UserRound },
  ]
  async function logout() {
    try { await signOut(); navigate('/login',{replace:true}) }
    catch { setLogoutError('Unable to sign out. Please retry.') }
  }
  return (
    <div className="workspace">
      {menu && <button aria-label="Close navigation" className="mobile-overlay" onClick={() => setMenu(false)} />}
      <aside className={'sidebar ' + (menu ? 'sidebar-open' : '')}>
        <div className="sidebar-brand"><div className="brand-logo"><img src={logo} alt="Nexbridge Services Ltd" /></div><div className="brand-product">IT SUPPORT <span>·</span> HELPDESK</div></div>
        <div className="nav-label">{administrator ? 'ADMINISTRATOR WORKSPACE' : technician ? 'IT WORKSPACE' : 'EMPLOYEE WORKSPACE'}</div>
        <nav aria-label="Main navigation">{nav.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} end={to === '/tickets'} onClick={() => setMenu(false)} className={({ isActive }) => 'nav-item ' + (isActive ? 'nav-active' : '')}><Icon size={19} /><span>{label}</span><ChevronRight size={15} className="nav-chevron" /></NavLink>)}</nav>
        <div className="sidebar-bottom">
          <div className="sidebar-help"><LifeBuoy size={20} /><div><strong>IT HelpDesk</strong><p>{technician ? 'Incident management' : 'Employee support'}</p></div></div>
          <div className="sidebar-user"><div className="avatar">{user.name.split(' ').map(p => p[0]).join('')}</div><div className="user-info"><strong>{user.name}</strong><span>{roleLabel}</span></div><button title="Sign out" aria-label="Sign out" onClick={logout}><LogOut size={19} /></button></div>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="topbar">
          <div className="flex items-center gap-3"><button className="mobile-menu" aria-label={menu ? 'Close navigation' : 'Open navigation'} aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X /> : <Menu />}</button><span className="topbar-path"><span className="breadcrumb-label">HelpDesk</span> <ChevronRight className="breadcrumb-label" size={14} /> <strong>{administrator ? 'Administrator' : technician ? 'IT Technician' : 'Employee'}</strong></span></div>
          <div className="workspace-toolbar"><NotificationLink user={user} /><span className="account-role">{roleLabel}</span></div>
        </header>
        <main className="workspace-content">{logoutError&&<p role="alert" className="form-error">{logoutError}</p>}<Outlet key={user.id} context={user} /></main><DeveloperFooter/>
      </div>
    </div>
  )
}
