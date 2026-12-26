import { createContext, useContext } from 'react'
import type { User, Role } from '@/types/domain'
export type AuthValue = { user: User | null; enterDemo: (role: Role) => void; signOut: () => void }
export const AuthContext = createContext<AuthValue | null>(null)
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('AuthProvider is required.')
  return context
}
