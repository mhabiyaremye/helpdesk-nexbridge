import { useState } from 'react'
import { NavLink, Outlet, Navigate, useNavigate } from 'react-router'
import { LayoutDashboard, Ticket, PlusCircle, LogOut, Menu, X, LifeBuoy, ChevronRight } from 'lucide-react'
import { useAuth } from '@/context/auth'
import logo from '@/assets/nexbridge-logo.webp'

export default function Workspace() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const [menu, setMenu] = useState(false)
  if (!user) return <Navigate to="/login" replace/>
  const nav = [{ to: '/dashboard', label: 'Overview', icon: LayoutDashboard }, { to: '/tickets', label: user.role === 'technician' ? 'All tickets' : 'My tickets', icon: Ticket }, { to: '/tickets/new', label: 'New ticket', icon: PlusCircle }]
  return <div className="workspace">
    {menu && <button aria-label="Close navigation" className="mobile-overlay" onClick={() => setMenu(false)}/>}
    <aside className={'sidebar ' + (menu ? 'sidebar-open':'')}>
      <div className="sidebar-brand"><div className="brand-logo"><img src={logo} alt="Nexbridge Services Ltd"/></div><div className="brand-product">IT SUPPORT <span>·</span> HELPDESK</div></div>
      <div className="nav-label">WORKSPACE</div>
      <nav aria-label="Main navigation">{nav.map(({to, label, icon: Icon}) => <NavLink key={to} to={to} end={to === '/tickets'} onClick={()=>setMenu(false)} className={({isActive})=> 'nav-item '+(isActive?'nav-active':'')}><Icon size={19}/><span>{label}</span><ChevronRight size={15} className="nav-chevron"/></NavLink>)}</nav>
      <div className="sidebar-bottom"><div className="sidebar-help"><LifeBuoy size={20}/><div><strong>IT HelpDesk</strong><p>Support workspace</p></div></div><div className="sidebar-user"><div className="avatar">{user.name.split(' ').map(p=>p[0]).join('')}</div><div className="user-info"><strong>{user.name}</strong><span>{user.role === 'technician' ? 'IT Technician' : 'Employee'}</span></div><button title="Sign out" aria-label="Sign out" onClick={()=>{signOut(); navigate('/login')}}><LogOut size={19}/></button></div></div>
    </aside>
    <div className="workspace-main"><header className="topbar"><div className="flex items-center gap-3"><button className="mobile-menu" aria-label={menu?'Close navigation':'Open navigation'} onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button><span className="topbar-path">HelpDesk <ChevronRight size={14}/> <strong>Workspace</strong></span></div><span className="demo-tag"><span/>Demo · sample data</span></header><main className="workspace-content"><Outlet context={user}/></main></div>
  </div>
}
