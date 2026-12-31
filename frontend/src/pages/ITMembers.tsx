import { useState } from 'react'
import { Navigate, useOutletContext } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { ShieldCheck, UsersRound } from 'lucide-react'
import { accountApi } from '@/services/api'
import type { ITMember, User } from '@/types/domain'

export default function ITMembers(){
  const user=useOutletContext<User>()
  const query=useQuery({queryKey:['it-members'],queryFn:accountApi.itMembers,enabled:user.role==='administrator'})
  const [roles,setRoles]=useState<Record<number,'technician'|'administrator'>>({})
  const [reasons,setReasons]=useState<Record<number,string>>({})
  const [busy,setBusy]=useState<number|null>(null)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  if(user.role!=='administrator')return <Navigate to="/dashboard" replace/>
  async function save(member:ITMember){
    const role=roles[member.id]??member.role
    const reason=reasons[member.id]?.trim()??''
    if(member.id===user.id||role===member.role||reason.length<5||busy!==null)return
    setBusy(member.id);setError('');setMessage('')
    try{
      await accountApi.setRole(member.id,role,reason)
      setMessage('IT role updated for '+member.name+'.')
      setRoles(current=>({...current,[member.id]:role}))
      setReasons(current=>({...current,[member.id]:''}))
      await query.refetch()
    }catch(err){setError(err instanceof Error?err.message:'Unable to update IT role.')}
    finally{setBusy(null)}
  }
  return <div className="space-y-5">
    <div className="page-intro"><div><p className="eyebrow">ADMINISTRATOR CONTROLS</p><h1>IT team access</h1><p>Assign technician or administrator permissions. Every role change requires a reason and is recorded in the audit report.</p></div><ShieldCheck size={30} className="text-blue-600"/></div>
    <section className="panel space-y-4 p-5">
      <div className="flex items-center gap-2"><UsersRound size={20}/><h2 className="font-semibold">IT members</h2></div>
      <p className="form-hint">Your own role cannot be changed here. The database also prevents removal of the last active administrator.</p>
      {query.isPending?<p role="status">Loading IT members…</p>:query.isError?<p role="alert">{query.error.message}</p>:query.data?.map(member=><article key={member.id} className="grid gap-3 border-t py-4 md:grid-cols-[1fr_180px_1fr_auto] md:items-end">
        <div><strong>{member.name}</strong><p className="text-sm text-slate-500">{member.email}</p><span className="text-xs text-slate-500">{member.active?'Active':'Inactive'}</span></div>
        <label className="text-sm">Role<select className="mt-1 w-full rounded-lg border px-3 py-2" value={roles[member.id]??member.role} disabled={member.id===user.id||busy!==null} onChange={e=>setRoles(current=>({...current,[member.id]:e.target.value as 'technician'|'administrator'}))}><option value="technician">IT Technician</option><option value="administrator">IT Administrator</option></select></label>
        <label className="text-sm">Reason<input className="mt-1 w-full rounded-lg border px-3 py-2" value={reasons[member.id]??''} maxLength={500} disabled={member.id===user.id||busy!==null} onChange={e=>setReasons(current=>({...current,[member.id]:e.target.value}))} placeholder="Why is this change needed?"/></label>
        <button className="primary-button" disabled={member.id===user.id||busy!==null||(roles[member.id]??member.role)===member.role||(reasons[member.id]?.trim().length??0)<5} onClick={()=>save(member)}>{busy===member.id?'Saving…':'Save role'}</button>
      </article>)}
      {message&&<p role="status" className="form-success">{message}</p>}
      {error&&<p role="alert" className="form-error">{error}</p>}
    </section>
  </div>
}
