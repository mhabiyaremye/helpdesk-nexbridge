import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { ArrowLeft, ArrowRight, Eye, EyeOff, Headphones, ShieldCheck, CircleCheck, Ticket } from 'lucide-react'
import { useAuth } from '@/context/auth'
import { authApi } from '@/services/api'
import DeveloperFooter from '@/components/DeveloperFooter'
import logo from '@/assets/nexbridge-logo.webp'

type Mode = 'login' | 'activate' | 'forgot' | 'reset' | 'register'
const copy = {
  login: { title:'Welcome back', description:'Sign in to your IT support workspace.', button:'Sign in' },
  register: { title:'Create an account', description:'Request employee access. IT will verify your identity and provide your activation link.', button:'Submit request' },
  activate: { title:'Activate your account', description:'Set a password for your IT-approved account.', button:'Activate account' },
  forgot: { title:'Forgot your password?', description:'Enter your account email. IT will verify your identity and assist with password recovery.', button:'Request recovery' },
  reset: { title:'Reset your password', description:'Choose a new password for your account.', button:'Reset password' },
}
export default function AuthPage({mode}: {mode:Mode}) {
  const { user, loading, signIn, signOut } = useAuth()
  const location = useLocation()
  const [visible,setVisible]=useState(false)
  const [message,setMessage]=useState(typeof location.state?.message==='string'?location.state.message:'')
  const [error,setError]=useState('')
  const [pending,setPending]=useState(false)
  const [done,setDone]=useState(false)
  const linkToken=new URLSearchParams(location.hash.slice(1)).get('token') || ''
  const tokenMode=mode==='activate'||mode==='reset'
  if(loading) return <div className="auth-loading"><p role="status">Checking your session…</p><DeveloperFooter/></div>
  if(user && !tokenMode) return <Navigate to="/dashboard" replace/>
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data=new FormData(e.currentTarget)
    const email=String(data.get('email')||'')
    const password=String(data.get('password')||'')
    if(tokenMode&&password!==String(data.get('confirm-password')||'')){setError('Passwords do not match.');return}
    setMessage('');setError('');setPending(true)
    try {
      if(mode==='login') await signIn(email,password)
      else {
        const result=mode==='register'?await authApi.register(String(data.get('name')||''),email):mode==='forgot'?await authApi.forgot(email):mode==='activate'?await authApi.activate(linkToken,password):await authApi.reset(linkToken,password)
        setMessage(result.message);setDone(mode!=='forgot')
        if(tokenMode && user) await signOut()
      }
    } catch(err) {setError(err instanceof Error?err.message:'Unable to complete the request.')}
    finally {setPending(false)}
  }
  return <div className="auth-page">
    <aside className="auth-visual"><div className="auth-visual-top"><div className="auth-brand-icon"><Headphones size={24}/></div><span>NEXBRIDGE HELPDESK</span></div><div className="auth-illustration" aria-hidden="true"><div className="illustration-orbit orbit-outer"/><div className="illustration-orbit orbit-inner"/><div className="illustration-card"><div className="illustration-head"><span className="illustration-icon"><Ticket size={24}/></span><div><div className="illustration-line long"/><div className="illustration-line short"/></div></div><div className="illustration-bar"><span/><span/><span/></div><div className="illustration-ticket"><span className="illustration-tick"><CircleCheck size={18}/></span><div className="illustration-line long"/><div className="illustration-pill"/></div><div className="illustration-ticket"><span className="illustration-tick blue"><ShieldCheck size={18}/></span><div className="illustration-line medium"/><div className="illustration-pill blue"/></div></div><div className="illustration-float"><CircleCheck size={26}/></div></div><div className="auth-visual-copy"><h2>IT support,<br/>made simpler.</h2><p>Report issues, track progress and keep work moving.</p></div></aside>
    <main className="auth-main"><div className="auth-inner"><img className="auth-logo" src={logo} alt="Nexbridge Services Ltd"/>
      {mode!=='login'&&<Link className="back-link auth-back" to="/login"><ArrowLeft size={16}/> Back to sign in</Link>}
      <div className="auth-heading"><h1>{copy[mode].title}</h1><p>{copy[mode].description}</p></div>
      <form className="auth-form" onSubmit={submit}>
        
        {mode==='register'&&<><label htmlFor="name">Full name</label><input id="name" name="name" required maxLength={100} autoComplete="name" placeholder="Your full name"/></>}
        {!tokenMode&&<><label htmlFor="email">Email address</label><input id="email" name="email" type="email" required autoComplete="email" placeholder="you@example.com"/></>}
        {(mode==='login'||tokenMode)&&<><div className="password-label"><label htmlFor="password">{tokenMode?'New password':'Password'}</label>{mode==='login'&&<Link to="/forgot-password">Forgot password?</Link>}</div><div className="password-field"><input id="password" name="password" maxLength={128} type={visible?'text':'password'} required minLength={mode==='login'?undefined:12} autoComplete={mode==='login'?'current-password':'new-password'} placeholder="Enter password"/><button type="button" aria-label={visible?'Hide password':'Show password'} onClick={()=>setVisible(!visible)}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></>}
        {tokenMode&&<><label htmlFor="confirm-password">Confirm new password</label><input id="confirm-password" name="confirm-password" type={visible?'text':'password'} required minLength={12} maxLength={128} autoComplete="new-password" placeholder="Confirm password"/><p className="password-hint">Choose at least 12 characters.</p></>}
        {tokenMode&&!linkToken&&<p role="alert" className="form-error">Open the invitation or password reset link provided by IT.</p>}
        {error&&<p role="alert" className="form-error">{error}</p>}
        {message&&<p role="status" className="auth-message">{message}</p>}
        <button type="submit" disabled={pending||done||(tokenMode&&!linkToken)} className="primary-button auth-submit">{pending?'Please wait…':copy[mode].button}<ArrowRight size={18}/></button>
      </form>
      {mode==='login'&&<p className="auth-switch">New employee? <Link to="/register">Create an account</Link></p>}
      {mode==='register'&&!done&&<p className="auth-switch">Already have an account? <Link to="/login">Sign in</Link></p>}
      {done&&<Link className="secondary-button" to="/login">Return to sign in</Link>}
      <DeveloperFooter/></div></main>
  </div>
}
