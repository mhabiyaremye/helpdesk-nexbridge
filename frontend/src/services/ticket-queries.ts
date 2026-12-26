import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { addComment, createTicket, getTicket, listTickets, updateTicket, listTechnicians } from './api'
import type { NewTicket, TicketUpdate, User } from '@/types/domain'

export const ticketKeys = {
  all: (user: User) => ['tickets', user.id, user.role] as const,
  detail: (user: User, id: number) => ['tickets', user.id, user.role, id] as const,
}
export const useTickets = (user: User) => useQuery({ queryKey: ticketKeys.all(user), queryFn: () => listTickets(user),refetchInterval:30000 })
export const useTicket = (user: User, id: number) => useQuery({ queryKey: ticketKeys.detail(user, id), queryFn: () => getTicket(user, id),refetchInterval:30000 })
export const useTechnicians=(user:User)=>useQuery({queryKey:["technicians",user.id],queryFn:listTechnicians})
export function useCreateTicket(user: User) {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (input: NewTicket) => createTicket(user, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ticketKeys.all(user) }) })
}
export function useUpdateTicket(user: User, id: number) {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (input: TicketUpdate) => updateTicket(user, id, input),
    onSuccess: (ticket) => {
      queryClient.setQueryData(ticketKeys.detail(user, id), ticket)
      void queryClient.invalidateQueries({ queryKey: ticketKeys.all(user) })
    } })
}
export function useAddComment(user: User, id: number) {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: (message: string) => addComment(user, id, message),
    onSuccess: (ticket) => {
      queryClient.setQueryData(ticketKeys.detail(user, id), ticket)
      void queryClient.invalidateQueries({ queryKey: ticketKeys.all(user) })
    } })
}
