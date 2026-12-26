import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AuthContext } from './auth'
import { demoUsers } from '@/services/demo-tickets'
import type { User, Role } from '@/types/domain'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const queryClient = useQueryClient()
  function enterDemo(role: Role) {
    queryClient.clear()
    setUser(demoUsers[role])
  }
  function signOut() {
    queryClient.clear()
    setUser(null)
  }
  return <AuthContext.Provider value={{ user, enterDemo, signOut }}>{children}</AuthContext.Provider>
}
