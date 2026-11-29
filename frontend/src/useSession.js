import { useSyncExternalStore } from 'react'
import { getSession, subscribeSession } from './session.js'
export default function useSession() {
  return useSyncExternalStore(subscribeSession, getSession)
}
