import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { listNotifications, markAllNotificationsRead, markNotificationRead } from './api'
import type { User } from '@/types/domain'

const key = (user: User) => ['notifications', user.id, user.role] as const
export function useNotifications(user: User) {
  return useQuery({ queryKey: key(user), queryFn: () => listNotifications(user), refetchInterval: 15000 })
}
export function useReadNotification(user: User) {
  const client = useQueryClient()
  return useMutation({ mutationFn: (id: string) => markNotificationRead(user, id), onSuccess: () => client.invalidateQueries({ queryKey: key(user) }) })
}
export function useReadAllNotifications(user: User) {
  const client = useQueryClient()
  return useMutation({ mutationFn: () => markAllNotificationsRead(user), onSuccess: () => client.invalidateQueries({ queryKey: key(user) }) })
}
