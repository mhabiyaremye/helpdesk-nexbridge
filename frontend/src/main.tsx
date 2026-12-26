import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '@/context/AuthProvider'
import App from './App'
import './index.css'
const root = document.getElementById('root')
if (!root) throw new Error('Root element not found')
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
createRoot(root).render(
  <StrictMode><BrowserRouter><QueryClientProvider client={queryClient}><AuthProvider><App/></AuthProvider></QueryClientProvider></BrowserRouter></StrictMode>,
)
