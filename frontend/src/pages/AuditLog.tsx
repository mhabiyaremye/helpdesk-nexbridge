import { useState } from 'react'
import { Navigate, useOutletContext } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { History, Search, ChevronLeft, ChevronRight } from 'lucide-react'
import { accountApi } from '@/services/api'
import { formatDateTime } from '@/lib/format'
import type { User } from '@/types/domain'

const actionLabels: Record<string,string> = {
  registered:'Employee registered', approved:'Employee approved', rejected:'Employee rejected',
  reopened:'Request reopened', disabled:'Employee deactivated', enabled:'Employee reactivated',
  activation_issued:'Activation link issued', activated:'Employee activated',
  recovery_requested:'Recovery requested', recovery_issued:'Recovery link issued',
  recovery_completed:'Recovery completed', password_changed:'Password changed',
  administrator_bootstrapped:'Initial administrator assigned', it_role_changed:'IT role changed',
  invited:'Account invited', invitation_issued:'Invitation reissued',
}
const actions = ['disabled','enabled','rejected','approved','invited','invitation_issued','it_role_changed','administrator_bootstrapped','recovery_issued','password_changed']
export default function AuditLog(){
  const user=useOutletContext<User>()
  const [search,setSearch]=useState('')
  const [action,setAction]=useState('all')
  const [page,setPage]=useState(0)
  const filters=new URLSearchParams({limit:'50',offset:String(page*50)})
  if(search.trim())filters.set('q',search.trim())
  if(action!=='all')filters.set('action',action)
  const query=useQuery({queryKey:['audit-report',user.id,search,action,page],queryFn:()=>accountApi.audit(filters),enabled:user.role==='administrator'})
  if(user.role!=='administrator')return <Navigate to="/dashboard" replace/>
  const rows=query.data?.items??[]
  return <div className="space-y-5">
    <div className="page-intro"><div><p className="eyebrow">SECURITY & ACCOUNTABILITY</p><h1>IT activity report</h1><p>Trace account changes to the IT member who performed them, including reasons and timestamps.</p></div><History size={30} className="text-blue-600"/></div>
    <section className="panel space-y-4 p-5">
      <div className="flex flex-wrap gap-3">
        <label className="search-field min-w-60 flex-1"><Search size={18}/><input aria-label="Search actors and employees" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} placeholder="Search IT member or employee…"/></label>
        <select aria-label="Filter by action" value={action} onChange={e=>{setAction(e.target.value);setPage(0)}} className="min-w-52 rounded-lg border px-3 py-2">
          <option value="all">All activity</option>{actions.map(value=><option key={value} value={value}>{actionLabels[value]??value}</option>)}
        </select>
      </div>
      {query.isPending?<p role="status">Loading audit records…</p>:query.isError?<p role="alert" className="form-error">{query.error.message}</p>:rows.length===0?<p className="form-hint">No matching audit records.</p>:
        <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead><tr><th className="py-3">Action</th><th>Performed by</th><th>Employee / target</th><th>Reason</th><th>Date and time</th></tr></thead><tbody>{rows.map(item=><tr key={item.id} className="border-t align-top"><td className="py-3 font-medium">{actionLabels[item.action]??item.action.replaceAll('_',' ')}</td><td>{item.actorName??'System'}<div className="text-xs text-slate-500">{item.actorEmail??'Automated bootstrap'}</div></td><td>{item.targetName}<div className="text-xs text-slate-500">{item.targetEmail}</div></td><td className="max-w-xs whitespace-normal">{item.reason||'—'}{item.details&&<div className="mt-1 text-xs text-slate-500">{JSON.stringify(item.details)}</div>}</td><td className="whitespace-nowrap">{formatDateTime(item.createdAt)}</td></tr>)}</tbody></table></div>}
      <div className="flex items-center justify-between border-t pt-3"><span className="text-sm text-slate-500">Page {page+1} · {rows.length} records</span><div className="flex gap-2"><button className="secondary-button" disabled={page===0} onClick={()=>setPage(p=>Math.max(0,p-1))}><ChevronLeft size={16}/>Previous</button><button className="secondary-button" disabled={rows.length<50} onClick={()=>setPage(p=>p+1)}>Next<ChevronRight size={16}/></button></div></div>
    </section>
  </div>
}
