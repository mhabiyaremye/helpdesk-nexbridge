import { Bell } from 'lucide-react'
import { Link } from 'react-router'
import type { User } from '@/types/domain'
import { useNotifications } from '@/services/notification-queries'

export default function NotificationLink({ user }: { user: User }) {
  const notifications = useNotifications(user)
  const unread = notifications.data?.filter(n => !n.readAt).length ?? 0
  return <Link className="notification-link" to="/notifications" aria-label={'Notifications, ' + unread + ' unread'}>
    <Bell size={20} />
    {unread > 0 && <span aria-hidden="true" className="notification-count">{unread > 99 ? '99+' : unread}</span>}
  </Link>
}
