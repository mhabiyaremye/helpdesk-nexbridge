import { createContext, useContext } from 'react'
import type { User } from '@/types/domain'
export type AuthValue = { user: User | null; loading: boolean; signIn: (email: string, password: string) => Promise<void>; signOut: () => Promise<void> }
export const AuthContext = createContext<AuthValue | null>(null)
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('AuthProvider is required.')
  return context
}
