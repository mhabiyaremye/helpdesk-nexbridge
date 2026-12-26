import { useState } from 'react'
import { Link, useOutletContext } from 'react-router'
import { Bell, CheckCheck, ArrowUpRight, Inbox } from 'lucide-react'
import type { User } from '@/types/domain'
import { useNotifications, useReadAllNotifications, useReadNotification } from '@/services/notification-queries'
import { formatDateTime } from '@/lib/format'

export default function Notifications() {
  const user = useOutletContext<User>()
  const query = useNotifications(user)
  const read = useReadNotification(user)
  const readAll = useReadAllNotifications(user)
  const [onlyUnread, setOnlyUnread] = useState(false)
  const all = query.data ?? []
  const unread = all.filter(n => !n.readAt).length
  const items = onlyUnread ? all.filter(n => !n.readAt) : all
  return <>
    <div className="page-intro"><div><p className="eyebrow">TICKET UPDATES</p><h1>Notifications</h1><p>{unread} unread · In-app demo notifications for your tickets.</p></div><button className="secondary-button" disabled={!unread || readAll.isPending} onClick={() => readAll.mutate()}><CheckCheck size={18} /> Mark all read</button></div>
    <section className="panel">
      <div className="status-tabs"><button type="button" aria-pressed={!onlyUnread} className={!onlyUnread ? 'tab-selected' : ''} onClick={() => setOnlyUnread(false)}>All <span>{all.length}</span></button><button type="button" aria-pressed={onlyUnread} className={onlyUnread ? 'tab-selected' : ''} onClick={() => setOnlyUnread(true)}>Unread <span>{unread}</span></button></div>
      {query.isPending ? <p className="p-6" role="status">Loading notifications…</p> : query.isError ? <p role="alert" className="p-6">{query.error.message}</p> : items.length ? <ul className="notification-list">{items.map(n => <li className={'notification-item ' + (!n.readAt ? 'notification-unread' : '')} key={n.id}>
        <div className="notification-item-icon"><Bell size={20} /></div>
        <div className="notification-content"><div><strong>{n.title}</strong>{!n.readAt && <span className="unread-dot" aria-label="Unread" />}</div><p>{n.message}</p><small>{formatDateTime(n.createdAt)}</small><Link className="text-link" to={'/tickets/' + n.ticketId} onClick={() => { if (!n.readAt) read.mutate(n.id) }}>View ticket HD-{n.ticketId} <ArrowUpRight size={14} /></Link></div>
        {!n.readAt && <button className="secondary-button notification-read" disabled={read.isPending} onClick={() => read.mutate(n.id)} aria-label={'Mark notification for HD-' + n.ticketId + ' as read'}><CheckCheck size={16} /> Mark read</button>}
      </li>)}</ul> : <div className="empty"><Inbox size={32} /><h3>{onlyUnread ? 'You are all caught up' : 'No notifications yet'}</h3><p>Ticket updates will appear here.</p></div>}
      {(read.error || readAll.error) && <p role="alert" className="form-error">{(read.error || readAll.error)?.message}</p>}
    </section>
  </>
}
