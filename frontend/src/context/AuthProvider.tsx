import { useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AuthContext } from './auth'
import { authApi } from '@/services/api'
import type { User } from '@/types/domain'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading,setLoading] = useState(true)
  const queryClient = useQueryClient()
  useEffect(()=>{
    let active=true
    authApi.me().then(u=>{if(active)setUser(u)}).catch(()=>{if(active)setUser(null)}).finally(()=>{if(active)setLoading(false)})
    function expire(){queryClient.clear();setUser(null)}
    window.addEventListener('helpdesk-session-expired',expire)
    return ()=>{active=false;window.removeEventListener('helpdesk-session-expired',expire)}
  },[queryClient])
  async function signIn(email:string,password:string) {
    const account=await authApi.login(email,password)
    queryClient.clear()
    setUser(account)
  }
  async function signOut() {
    await authApi.logout()
    queryClient.clear()
    setUser(null)
  }
  return <AuthContext.Provider value={{user,loading,signIn,signOut}}>{children}</AuthContext.Provider>
}
