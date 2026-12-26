import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useOutletContext, useNavigate, Link, Navigate } from 'react-router'
import { ArrowLeft, UploadCloud, X } from 'lucide-react'
import { categories, deviceTypes, type Category, type DeviceType, type User } from '@/types/domain'
import { useCreateTicket } from '@/services/ticket-queries'
import { validateAttachments, validateNewTicket } from '@/lib/ticket-validation'

function FilePreview({ file, onRemove }: { file: File; onRemove: () => void }) {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(file)
    if (image.current) image.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return <div className="attachment-row"><img ref={image} alt={'Preview of ' + file.name} className="attachment-thumbnail" /><span>{file.name}</span><small>{(file.size / 1024).toFixed(0)} KB</small><button type="button" aria-label={'Remove ' + file.name} onClick={onRemove}><X size={18} /></button></div>
}

function TicketForm({ user }: { user: User }) {
  const navigate = useNavigate()
  const create = useCreateTicket(user)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<Category | ''>('')
  const [deviceType, setDeviceType] = useState<DeviceType | ''>('')
  const [location, setLocation] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')

  function addFiles(input: FileList | null) {
    if (!input) return
    const selected = [...files, ...input]
    const invalid = validateAttachments(selected)
    if (invalid) { setError(invalid); return }
    setFiles(selected)
    setError('')
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!category || !deviceType) { setError('Choose the affected device or service and an issue category.'); return }
    const input = { title, description, category, deviceType, location, files }
    const invalid = validateNewTicket(input)
    if (invalid) { setError(invalid); return }
    setError('')
    create.mutate(input, { onSuccess: t => navigate('/tickets/' + t.id) })
  }

  return <>
    <Link className="back-link" to="/tickets"><ArrowLeft size={17} /> Back to my tickets</Link>
    <div className="page-intro"><div><h1>Submit a support ticket</h1><p>Tell IT what device or service is affected, where the issue is happening, and what went wrong.</p></div></div>
    <form onSubmit={submit} className="panel form-panel">
      <div className="form-section">
        <h2>Affected equipment or service</h2>
        <label htmlFor="device">Device or service *</label>
        <select id="device" required value={deviceType} onChange={e => setDeviceType(e.target.value as DeviceType | '')}><option value="" disabled>Select affected equipment</option>{deviceTypes.map(d => <option key={d}>{d}</option>)}</select>
        <label htmlFor="category">Issue category *</label>
        <select id="category" required value={category} onChange={e => setCategory(e.target.value as Category | '')}><option value="" disabled>Select the type of problem</option>{categories.map(c => <option key={c}>{c}</option>)}</select>
        <label htmlFor="location">Location / department (optional)</label>
        <input id="location" maxLength={100} value={location} onChange={e => setLocation(e.target.value)} placeholder="e.g. Admin room, customer support, server room" />
        <hr /><h2>Issue details</h2>
        <label htmlFor="title">Issue title *</label><input id="title" required maxLength={120} placeholder="e.g. Unable to connect to VPN" value={title} onChange={e => setTitle(e.target.value)} />
        <label htmlFor="description">Description *</label><textarea id="description" required rows={6} maxLength={3000} placeholder="What happened? Include any error message and what you have already tried." value={description} onChange={e => setDescription(e.target.value)} />
        <div className="flex justify-between gap-3 text-xs text-slate-500"><span>Do not include passwords, customer records or confidential information.</span><span>{description.length}/3000</span></div>
      </div>
      <div className="form-section attachment-section">
        <h2>Attachments</h2><p>Optional screenshots of the issue. Only the IT team and you can view attachments.</p>
        <label className="upload-zone" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); addFiles(e.dataTransfer.files) }}><UploadCloud size={30} /><strong>Choose images or drag and drop</strong><small>PNG, JPEG, WebP · 5 MB each · up to 3</small><input type="file" multiple accept=".png,.jpg,.jpeg,.webp" aria-label="Choose screenshots" onChange={e => { addFiles(e.target.files); e.target.value = '' }} /></label>
        {files.map((f, i) => <FilePreview key={f.name + f.lastModified + i} file={f} onRemove={() => { setFiles(old => old.filter((_, index) => index !== i)); setError('') }} />)}
      </div>
      {error && <p role="alert" className="form-error">{error}</p>}{create.error && <p role="alert" className="form-error">{create.error.message}</p>}
      <div className="form-actions"><Link className="secondary-button" to="/tickets">Cancel</Link><button className="primary-button" disabled={create.isPending} type="submit">{create.isPending ? 'Submitting…' : 'Submit ticket'}</button></div>
    </form>
  </>
}

export default function NewTicket() {
  const user = useOutletContext<User>()
  if (user.role !== 'employee') return <Navigate to="/tickets" replace />
  return <TicketForm user={user} />
}
