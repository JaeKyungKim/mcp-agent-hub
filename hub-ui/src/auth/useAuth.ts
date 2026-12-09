// 로그인 상태 훅 — authClient 의 상태를 React 로(AuthGate · AccountMenu)
import { useEffect, useState } from 'react'
import { getAuthState, onAuthState, type AuthState } from './authClient'

export function useAuth(): AuthState {
  const [s, setS] = useState<AuthState>(getAuthState())
  useEffect(() => onAuthState(setS), [])
  return s
}
