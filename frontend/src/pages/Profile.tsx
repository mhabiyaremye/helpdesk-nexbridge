import { useState, type FormEvent } from 'react'
import { useNavigate, useOutletContext } from 'react-router'
import { ShieldCheck } from 'lucide-react'
import { authApi } from '@/services/api'
import type { User } from '@/types/domain'

export default function Profile(){
  const user=useOutletContext<User>()
  const navigate=useNavigate()
  const [pending,setPending]=useState(false),[error,setError]=useState('')
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const data=new FormData(e.currentTarget)
    const password=String(data.get('password')||'')
    if(password!==data.get('confirm')){setError('Passwords do not match.');return}
    setError('');setPending(true)
    try{const result=await authApi.changePassword(String(data.get('current')||''),password);window.dispatchEvent(new Event('helpdesk-session-expired'));navigate('/login',{replace:true,state:{message:result.message}})}
    catch(err){setError(err instanceof Error?err.message:'Unable to change password.')}
    finally{setPending(false)}
  }
  return <><div className="page-intro"><div><p className="eyebrow">ACCOUNT SETTINGS</p><h1>My account</h1><p>Review your account details and keep your password secure.</p></div><ShieldCheck size={30} className="text-blue-600"/></div>
    <section className="panel form-panel"><div className="form-section"><h2>Profile</h2><dl className="details-list"><dt>Name</dt><dd>{user.name}</dd><dt>Email</dt><dd>{user.email}</dd><dt>Role</dt><dd>{user.role==='technician'?'IT Technician':'Employee'}</dd></dl></div><form onSubmit={submit} className="form-section">
    <h2>Change password</h2><p className="form-hint">Changing your password signs you out of all sessions.</p>
    <label htmlFor="current-password">Current password</label><input id="current-password" name="current" type="password" required maxLength={128} autoComplete="current-password"/>
    <label htmlFor="new-password">New password</label><input id="new-password" name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password"/>
    <label htmlFor="confirm">Confirm new password</label><input id="confirm" name="confirm" type="password" required minLength={12} maxLength={128} autoComplete="new-password"/>
    {error&&<p className="form-error" role="alert">{error}</p>}<button className="primary-button" disabled={pending}>{pending?'Updating…':'Change password'}</button>
    </form></section></>
}
