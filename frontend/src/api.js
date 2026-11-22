const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(
  /\/$/,
  '',
)

const SKIP_REFRESH_PATHS = new Set([
  '/auth/login',
  '/auth/refresh',
  '/auth/logout',
  '/auth/change-password',
])

let refreshPromise = null

async function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const response = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      })
      const payload =
        response.status === 204 ? null : await response.json().catch(() => null)
      if (!response.ok || !payload?.accessToken) {
        localStorage.removeItem('auth_token')
        localStorage.removeItem('auth_user')
        return null
      }
      localStorage.setItem('auth_token', payload.accessToken)
      if (payload.user) {
        localStorage.setItem('auth_user', JSON.stringify(payload.user))
      }
      return payload.accessToken
    })().finally(() => {
      refreshPromise = null
    })
  }
  return refreshPromise
}

async function sendRequest(path, { method, body, signal, contentType, token }) {
  return fetch(`${API_BASE}/api${path}`, {
    method,
    signal,
    credentials: 'include',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': contentType }),
    },
    body:
      body === undefined
        ? undefined
        : contentType === 'text/csv'
          ? body
          : JSON.stringify(body),
  })
}

export async function apiRequest(
  path,
  { method = 'GET', body, signal, contentType = 'application/json' } = {},
) {
  let token = localStorage.getItem('auth_token')
  let response = await sendRequest(path, {
    method,
    body,
    signal,
    contentType,
    token,
  })

  if (
    response.status === 401 &&
    token &&
    !SKIP_REFRESH_PATHS.has(path) &&
    !signal?.aborted
  ) {
    const nextToken = await refreshAccessToken()
    if (nextToken) {
      token = nextToken
      response = await sendRequest(path, {
        method,
        body,
        signal,
        contentType,
        token,
      })
    }
  }

  const payload =
    response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(
      payload?.message || 'Permintaan tidak berhasil. Coba lagi.',
    )
    error.status = response.status
    error.details = payload?.error?.details
    throw error
  }
  return payload
}
