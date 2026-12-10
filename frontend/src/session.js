export const API_BASE = (
  import.meta.env?.VITE_API_URL || 'http://localhost:4000'
).replace(/\/$/, '')

let session = { user: null, token: null, status: 'restoring', error: null }
let refreshPromise = null
let generation = 0
const listeners = new Set()
const channel =
  typeof BroadcastChannel === 'function'
    ? new BroadcastChannel('capstone-session')
    : null

// Remove credentials left by earlier frontend versions; sessions now use the HttpOnly cookie.
try {
  localStorage.removeItem('auth_token')
  localStorage.removeItem('auth_user')
} catch {
  /* Storage may be disabled by the browser. */
}

function publish(next) {
  session = next
  listeners.forEach((listener) => listener())
}

export const getSession = () => session
export const getAccessToken = () => session.token
export function subscribeSession(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function clearSession({ broadcast = true } = {}) {
  generation += 1
  publish({ user: null, token: null, status: 'anonymous', error: null })
  if (broadcast) channel?.postMessage('logout')
}

if (channel)
  channel.onmessage = ({ data }) => {
    if (data === 'logout') clearSession({ broadcast: false })
  }

export function updateSessionUser(user) {
  publish({ ...session, user })
}

async function authRequest(path, body) {
  const response = await fetch(`${API_BASE}/api/auth/${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(path === 'logout' && session.token
        ? { Authorization: `Bearer ${session.token}` }
        : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const payload =
    response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(
      payload?.message || 'Unable to reach the login service. Please try again.',
    )
    error.status = response.status
    throw error
  }
  return payload
}

export async function login(identifier, password) {
  const payload = await authRequest('login', { identifier, password })
  if (!payload.accessToken || !payload.user)
    throw new Error('The login response is incomplete. Please try again.')
  generation += 1
  publish({
    token: payload.accessToken,
    user: payload.user,
    status: 'authenticated',
    error: null,
  })
  return payload.user
}

export async function logout() {
  try {
    await authRequest('logout')
  } catch (error) {
    if (error.status !== 401) throw error
  }
  clearSession()
}

export function restoreSession({ force = false } = {}) {
  if (refreshPromise) return refreshPromise
  if (!force && session.status !== 'restoring' && session.status !== 'error')
    return Promise.resolve(session.token)
  const started = generation
  if (!session.token) publish({ ...session, status: 'restoring', error: null })
  const refresh = async () => {
    try {
      const payload = await authRequest('refresh')
      if (!payload?.accessToken || !payload.user)
        throw new Error('The session response is incomplete.')
      if (started === generation)
        publish({
          token: payload.accessToken,
          user: payload.user,
          status: 'authenticated',
          error: null,
        })
    } catch (error) {
      if (started === generation) {
        if (error.status === 401) clearSession({ broadcast: false })
        else publish({ ...session, status: 'error', error })
      }
    }
    return session.status === 'authenticated' ? session.token : null
  }
  // Refresh cookies rotate. Serialize refreshes from tabs on the same origin.
  refreshPromise = (
    globalThis.navigator?.locks
      ? navigator.locks.request('capstone-refresh', refresh)
      : refresh()
  ).finally(() => {
    refreshPromise = null
  })
  return refreshPromise
}

export function homeForRole(role) {
  return role === 'super_admin'
    ? '/admin/users'
    : role === 'staff'
      ? '/advisor'
      : role === 'student'
        ? '/student'
        : '/'
}
