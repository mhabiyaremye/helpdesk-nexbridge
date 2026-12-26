import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { ArrowLeft, ArrowRight, Eye, EyeOff, Headphones, ShieldCheck, CircleCheck, Ticket } from 'lucide-react'
import { useAuth } from '@/context/auth'
import type { Role } from '@/types/domain'
import logo from '@/assets/nexbridge-logo.webp'

type Mode = 'login' | 'register' | 'forgot' | 'reset'
const copy = {
  login: { title:'Welcome back', description:'Sign in to your IT support workspace.', button:'Sign in' },
  register: { title:'Create your account', description:'Request access to the employee workspace.', button:'Create account' },
  forgot: { title:'Forgot your password?', description:'Enter your email address to request a reset link.', button:'Request reset link' },
  reset: { title:'Reset your password', description:'Choose a new password for your account.', button:'Reset password' },
}
export default function AuthPage({mode}: {mode:Mode}) {
  const { user, enterDemo } = useAuth()
  const navigate=useNavigate()
  const [visible,setVisible]=useState(false)
  const [message,setMessage]=useState('')
  if(user) return <Navigate to="/dashboard" replace/>
  function submit(e:FormEvent) {
    e.preventDefault()
    setMessage('Authentication is not connected to a backend yet. No credentials were sent and no account or reset request was created. Use the demo workspace below.')
  }
  function demo(role:Role){enterDemo(role);navigate('/dashboard')}
  return <div className="auth-page">
    <aside className="auth-visual"><div className="auth-visual-top"><div className="auth-brand-icon"><Headphones size={24}/></div><span>NEXBRIDGE HELPDESK</span></div><div className="auth-illustration" aria-hidden="true"><div className="illustration-orbit orbit-outer"/><div className="illustration-orbit orbit-inner"/><div className="illustration-card"><div className="illustration-head"><span className="illustration-icon"><Ticket size={24}/></span><div><div className="illustration-line long"/><div className="illustration-line short"/></div></div><div className="illustration-bar"><span/><span/><span/></div><div className="illustration-ticket"><span className="illustration-tick"><CircleCheck size={18}/></span><div className="illustration-line long"/><div className="illustration-pill"/></div><div className="illustration-ticket"><span className="illustration-tick blue"><ShieldCheck size={18}/></span><div className="illustration-line medium"/><div className="illustration-pill blue"/></div></div><div className="illustration-float"><CircleCheck size={26}/></div></div><div className="auth-visual-copy"><h2>IT support,<br/>made simpler.</h2><p>Report issues, track progress and keep work moving.</p></div></aside>
    <main className="auth-main"><div className="auth-inner"><img className="auth-logo" src={logo} alt="Nexbridge Services Ltd"/>
      {mode!=='login'&&<Link className="back-link auth-back" to="/login"><ArrowLeft size={16}/> Back to sign in</Link>}
      <div className="auth-heading"><h1>{copy[mode].title}</h1><p>{copy[mode].description}</p></div>
      <form className="auth-form" onSubmit={submit}>
        {mode==='register'&&<><label htmlFor="full-name">Full name</label><input id="full-name" required autoComplete="name" placeholder="Your full name"/></>}
        {mode!=='reset'&&<><label htmlFor="email">Email address</label><input id="email" type="email" required autoComplete="email" placeholder="you@example.com"/></>}
        {mode!=='forgot'&&<><div className="password-label"><label htmlFor="password">{mode==='reset'?'New password':'Password'}</label>{mode==='login'&&<Link to="/forgot-password">Forgot password?</Link>}</div><div className="password-field"><input id="password" type={visible?'text':'password'} required minLength={mode==='login'?undefined:12} autoComplete={mode==='login'?'current-password':'new-password'} placeholder="Enter password"/><button type="button" aria-label={visible?'Hide password':'Show password'} onClick={()=>setVisible(!visible)}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></>}
        {mode!=='login'&&mode!=='forgot'&&<p className="password-hint">Choose at least 12 characters.</p>}
        {message&&<p role="status" className="demo-notice">{message}</p>}
        <button type="submit" className="primary-button auth-submit">{copy[mode].button}<ArrowRight size={18}/></button>
      </form>
      {mode==='login'&&<p className="auth-switch">New employee? <Link to="/register">Create an account</Link></p>}
      <div className="demo-access"><div className="demo-heading"><span/><strong>Preview the application</strong><span/></div><p>Fictional data only. No live authentication or password delivery.</p><div className="demo-buttons"><button type="button" className="secondary-button" onClick={()=>demo('employee')}>Employee demo</button><button type="button" className="secondary-button" onClick={()=>demo('technician')}>Technician demo</button></div></div>
      <footer className="auth-footer">Independent portfolio demonstration · Nexbridge HelpDesk</footer></div></main>
  </div>
}
