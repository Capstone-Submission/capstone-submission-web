export async function apiRequest(
  path,
  { method = 'GET', body, signal, contentType = 'application/json' } = {},
) {
  const token = localStorage.getItem('auth_token')
  const response = await fetch(
    `${(import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(/\/$/, '')}/api${path}`,
    {
      method,
      signal,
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
    },
  )
  const payload = response.status === 204 ? null : await response.json()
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
