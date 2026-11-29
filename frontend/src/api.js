import {
  API_BASE,
  clearSession,
  getAccessToken,
  getSession,
  restoreSession,
} from './session.js'

async function request(
  path,
  { method = 'GET', body, signal, contentType = 'application/json' } = {},
) {
  const protectedPath =
    !path.startsWith('/public/') && !path.startsWith('/auth/')
  if (protectedPath && getSession().status === 'restoring')
    await restoreSession()
  const multipart = body instanceof FormData
  const send = (token) =>
    fetch(`${API_BASE}/api${path}`, {
      method,
      signal,
      credentials: 'include',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined || multipart
          ? {}
          : { 'Content-Type': contentType }),
      },
      body:
        body === undefined
          ? undefined
          : multipart || contentType === 'text/csv'
            ? body
            : JSON.stringify(body),
    })
  const token = getAccessToken()
  let response = await send(token)
  if (
    response.status === 401 &&
    !['/auth/login', '/auth/refresh', '/auth/logout'].includes(path) &&
    !signal?.aborted
  ) {
    const renewed =
      getAccessToken() !== token
        ? getAccessToken()
        : await restoreSession({ force: true })
    if (renewed) response = await send(renewed)
    else if (getSession().error) throw getSession().error
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    const error = new Error(
      payload?.message || 'Permintaan tidak berhasil. Coba lagi.',
    )
    error.status = response.status
    error.code = payload?.error?.code
    error.details = payload?.error?.details
    if (response.status === 401 && protectedPath)
      clearSession({ broadcast: false })
    throw error
  }
  return response
}

export async function apiRequest(path, options) {
  const response = await request(path, options)
  return response.status === 204 ? null : response.json()
}

export async function apiBlob(path, options) {
  return (await request(path, options)).blob()
}
