import { useState, type FormEvent } from 'react'
import { useOutletContext, useNavigate, Link } from 'react-router'
import { ArrowLeft, UploadCloud, FileImage, X } from 'lucide-react'
import { categories, type Category, type User } from '@/types/domain'
import { useCreateTicket } from '@/services/ticket-queries'
const allowed = ['image/png','image/jpeg','image/webp']
export default function NewTicket() {
  const user = useOutletContext<User>()
  const navigate = useNavigate()
  const create = useCreateTicket(user)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category,setCategory] = useState<Category>('Hardware')
  const [files,setFiles] = useState<File[]>([])
  const [error,setError] = useState('')
  function addFiles(input: FileList | null) {
    if (!input) return
    const selected = [...input]
    if (selected.some(f => !allowed.includes(f.type)||f.size>5*1024*1024)) {setError('Choose PNG, JPEG or WebP images up to 5 MB each.'); return}
    if (files.length+selected.length>3) {setError('A maximum of three images is allowed.'); return}
    setFiles(old=>[...old,...selected]);setError('')
  }
  function submit(e: FormEvent) {
    e.preventDefault();if(!title.trim()||!description.trim()){setError('Complete the title and description.');return}
    create.mutate({title,description,category,files},{onSuccess:t=>navigate('/tickets/'+t.id)})
  }
  return <><Link className="back-link" to="/tickets"><ArrowLeft size={17}/> Back to tickets</Link><div className="page-intro"><div><h1>Submit a support ticket</h1><p>Describe your issue so IT can investigate it.</p></div></div>
  <form onSubmit={submit} className="panel form-panel"><div className="form-section"><h2>Issue details</h2><label htmlFor="title">Issue title *</label><input id="title" required maxLength={120} placeholder="e.g. Unable to connect to VPN" value={title} onChange={e=>setTitle(e.target.value)}/><label htmlFor="category">Category *</label><select id="category" value={category} onChange={e=>setCategory(e.target.value as Category)}>{categories.map(c=><option key={c}>{c}</option>)}</select><label htmlFor="description">Description *</label><textarea id="description" required rows={6} maxLength={3000} placeholder="What happened? Include any error message and what you have already tried." value={description} onChange={e=>setDescription(e.target.value)}/><div className="flex justify-between text-xs text-slate-500"><span>Do not include passwords or confidential information.</span><span>{description.length}/3000</span></div></div>
  <div className="form-section attachment-section"><h2>Attachments</h2><p>Optional screenshots of the issue (demo only).</p><label className="upload-zone" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();addFiles(e.dataTransfer.files)}}><UploadCloud size={30}/><strong>Choose images or drag and drop</strong><small>PNG, JPEG, WebP · 5 MB each · up to 3</small><input type="file" multiple accept=".png,.jpg,.jpeg,.webp" aria-label="Choose screenshots" onChange={e=>{addFiles(e.target.files);e.target.value=''}}/></label>{files.map((f,i)=><div className="attachment-row" key={f.name+i}><FileImage size={20}/><span>{f.name}</span><small>{(f.size/1024).toFixed(0)} KB</small><button type="button" aria-label={'Remove '+f.name} onClick={()=>setFiles(old=>old.filter((_,idx)=>i!==idx))}><X size={18}/></button></div>)}</div>
  {error&&<p role="alert" className="form-error">{error}</p>}{create.error&&<p role="alert" className="form-error">{create.error.message}</p>}
  <div className="form-actions"><Link className="secondary-button" to="/tickets">Cancel</Link><button className="primary-button" disabled={create.isPending} type="submit">{create.isPending?'Submitting…':'Submit ticket'}</button></div></form></>
}
