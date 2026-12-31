import { useState, type FormEvent } from 'react'
import { Navigate, useOutletContext } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { UsersRound, Search, UserCheck, ShieldAlert, Copy, History, X } from 'lucide-react'
import { accountApi } from '@/services/api'
import { formatDateTime } from '@/lib/format'
import type { AccountAction, AccountStatus, EmployeeAccount, User, AccountActionResult } from '@/types/domain'

const states: Record<AccountStatus,string>={pending:'Pending approval',approved:'Approved',rejected:'Rejected',disabled:'Disabled'}
const actions: Record<AccountAction,string>={approve:'Approve and issue activation link',reject:'Reject access request',disable:'Deactivate account',enable:'Reactivate account',activation:'Issue new activation link',recovery:'Issue password reset link',reconsider:'Reopen for review'}
const requiresReason=(a:AccountAction)=>['reject','disable','enable','reconsider'].includes(a)
const verified=(a:AccountAction)=>['approve','activation','recovery','enable','reconsider'].includes(a)
const actionChoices=(a:EmployeeAccount): AccountAction[]=>a.status==='pending'?['approve','reject']:a.status==='disabled'?['enable']:a.status==='approved'?a.activated?['recovery','disable']:['activation','disable']:['reconsider']
type Filter='all'|'pending'|'approved'|'recovery'|'disabled'|'rejected'
function AccountManager({ user }: {user: User}) {
  const q=useQuery({queryKey:['accounts',user.id],queryFn:accountApi.list,refetchInterval:20000})
  const [filter,setFilter]=useState<Filter>('all')
  const [search,setSearch]=useState('')
  const [selectedId,setSelectedId]=useState<number|null>(null)
  const [action,setAction]=useState<AccountAction|''>('')
  const [confirmed,setConfirmed]=useState(false)
  const [reason,setReason]=useState('')
  const [busy,setBusy]=useState(false)
  const [result,setResult]=useState<AccountActionResult|null>(null)
  const [error,setError]=useState('')
  const [copied,setCopied]=useState(false)
  const all=q.data??[]
  const selected=all.find(a=>a.id===selectedId)
  const history=useQuery({queryKey:['account-activity',user.id,selectedId],queryFn:()=>accountApi.activity(selectedId!),enabled:selectedId!==null})
  const counts={all:all.length,pending:all.filter(a=>a.status==='pending').length,approved:all.filter(a=>a.status==='approved').length,recovery:all.filter(a=>a.recoveryRequestedAt).length,disabled:all.filter(a=>a.status==='disabled').length,rejected:all.filter(a=>a.status==='rejected').length}
  const filters: [Filter,string][]=[['all','All accounts'],['pending','Pending'],['approved','Approved'],['recovery','Recovery requests'],['disabled','Disabled'],['rejected','Rejected']]
  const shown=all.filter(a=>(filter==='all'||(filter==='recovery'?!!a.recoveryRequestedAt:a.status===filter))&&[a.name,a.email].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  function choose(id:number|null){setSelectedId(id);setAction('');setConfirmed(false);setReason('');setResult(null);setError('');setCopied(false)}
  async function submit(e:FormEvent){
    e.preventDefault()
    if(!selected||!action||!confirmed||busy||(requiresReason(action)&&reason.trim().length<5))return
    setBusy(true);setError('');setResult(null);setCopied(false)
    try{const response=await accountApi.action(selected.id,action,verified(action),reason.trim());setResult(response);setAction('');setConfirmed(false);setReason('');await Promise.all([q.refetch(),history.refetch()])}
    catch(err){setError(err instanceof Error?err.message:'Unable to update this account.')}
    finally{setBusy(false)}
  }
  async function copy(){
    if(!result?.link)return
    try{await navigator.clipboard.writeText(result.link.url);setCopied(true)}
    catch{setError('Copy the link manually from the field below.')}
  }
  return <>
    <div className="page-intro"><div><p className="eyebrow">IT ADMINISTRATION</p><h1>Employee accounts</h1><p>Review access requests, control account status and assist employees with password recovery.</p></div><UsersRound size={30} className="text-blue-600"/></div>
    <div className="account-metrics">
      <button className="panel account-metric" onClick={()=>setFilter('pending')}><span className="stat-icon amber"><UserCheck size={20}/></span><span>Pending approval<strong>{counts.pending}</strong></span></button>
      <button className="panel account-metric" onClick={()=>setFilter('approved')}><span className="stat-icon green"><UsersRound size={20}/></span><span>Approved accounts<strong>{counts.approved}</strong></span></button>
      <button className="panel account-metric" onClick={()=>setFilter('recovery')}><span className="stat-icon blue"><ShieldAlert size={20}/></span><span>Recovery requests<strong>{counts.recovery}</strong></span></button>
    </div>
    <div className="accounts-layout">
      <section className="panel">
        <div className="status-tabs" role="group" aria-label="Account status filter">{filters.map(([value,label])=><button type="button" key={value} aria-pressed={filter===value} className={filter===value?'tab-selected':''} onClick={()=>setFilter(value)}>{label}<span>{counts[value]}</span></button>)}</div>
        <div className="filters"><div className="search-field"><Search size={18}/><input aria-label="Search employee accounts" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search by name or email…"/></div></div>
        {q.isPending?<p className="p-6" role="status">Loading employee accounts…</p>:q.isError?<p role="alert" className="p-6">{q.error.message}</p>:shown.length?
          <div className="account-list">{shown.map(a=><button type="button" key={a.id} disabled={busy} className={'account-row '+(a.id===selectedId?'account-selected':'')} aria-pressed={a.id===selectedId} onClick={()=>choose(a.id)}><div className="account-initials">{a.name.split(' ').slice(0,2).map(x=>x[0]).join('').toUpperCase()}</div><div className="account-person"><strong>{a.name}</strong><small>{a.email}</small>{a.recoveryRequestedAt&&<span className="account-recovery">Recovery requested</span>}</div><span className={'account-state '+a.status}>{a.status==='approved'&&!a.activated?'Awaiting activation':states[a.status]}</span></button>)}</div>:<div className="empty"><UsersRound size={32}/><h3>No matching accounts</h3><p>New employee requests will appear here.</p></div>}
      </section>
      {selected&&<div className="account-detail">
        <section className="panel">
          <div className="panel-heading"><div><h2>{selected.name}</h2><p>{selected.email}</p></div><button className="icon-button" type="button" aria-label="Close account details" disabled={busy} onClick={()=>choose(null)}><X size={19}/></button></div>
          <div className="form-section"><dl className="details-list"><dt>Status</dt><dd>{selected.status==='approved'&&!selected.activated?'Awaiting activation':states[selected.status]}</dd><dt>Requested</dt><dd>{formatDateTime(selected.createdAt)}</dd><dt>Recovery request</dt><dd>{selected.recoveryRequestedAt?formatDateTime(selected.recoveryRequestedAt):'None'}</dd></dl>
          {actionChoices(selected).length>0&&<form className="account-action-form" onSubmit={submit}>
            <label htmlFor="account-action">Account action</label><select id="account-action" value={action} disabled={busy} onChange={e=>{setAction(e.target.value as AccountAction|'');setConfirmed(false);setReason('');setResult(null);setCopied(false);setError('')}}><option value="">Choose an action</option>{actionChoices(selected).map(a=><option key={a} value={a}>{actions[a]}</option>)}</select>
            {action&&<><label htmlFor="account-reason">Reason {requiresReason(action)?'(required)':'(optional)'}</label><textarea id="account-reason" rows={3} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Record why this action is necessary…" disabled={busy}/><label className="account-confirm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/><span>{verified(action)?'I verified this employee’s identity and authorization to receive access or recovery.':'I confirm this account action.'}</span></label><button className="primary-button" disabled={!confirmed||busy||(requiresReason(action)&&reason.trim().length<5)}>{busy?'Working…':actions[action]}</button></>}
          </form>}
          {error&&<p className="form-error" role="alert">{error}</p>}
          {result&&<div className="account-result" role="status"><strong>{result.message}</strong>{result.link&&<><p>Share this single-use link privately with the verified employee. Do not paste into a shared ticket or group chat.</p><label htmlFor="private-link">Private activation or recovery link</label><input id="private-link" readOnly value={result.link.url} onFocus={e=>e.target.select()}/><small>Expires {formatDateTime(result.link.expiresAt)}. Close this panel after sharing.</small><button type="button" className="secondary-button" onClick={copy}><Copy size={16}/>{copied?'Copied':'Copy private link'}</button></>}</div>}
          {selected.status==='rejected'&&<p className="form-hint">This request was rejected. Reopen it only after verifying the employee and the reason for reconsideration.</p>}
          </div>
        </section>
        <section className="panel"><div className="panel-heading"><h2>Account activity</h2><History size={19}/></div><div className="account-history">{history.isPending?<p>Loading…</p>:history.isError?<p role="alert">Unable to load history.</p>:history.data?.length?history.data.map(item=><div key={item.id}><strong>{item.action.replaceAll('_',' ')}</strong><small>{item.actorName??'System'}{item.actorEmail?' ('+item.actorEmail+')':''} · {formatDateTime(item.createdAt)}</small>{item.reason&&<p className="form-hint">{item.reason}</p>}</div>):<p>No activity recorded.</p>}</div></section>
      </div>}
    </div>
  </>
}
export default function Accounts(){
  const user=useOutletContext<User>()
  return user.role==='administrator'?<AccountManager user={user}/>:<Navigate to="/dashboard" replace/>
}
