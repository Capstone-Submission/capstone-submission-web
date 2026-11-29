import { useCallback, useEffect, useState } from 'react'
import { apiRequest } from './api.js'

export default function useApiResource(path, { keepPrevious = false } = {}) {
  const [version, setVersion] = useState(0)
  const [state, setState] = useState(null)
  const key = `${path}:${version}`
  useEffect(() => {
    const controller = new AbortController()
    apiRequest(path, { signal: controller.signal })
      .then((payload) => {
        if (!controller.signal.aborted) setState({ key, path, payload })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ key, error })
      })
    return () => controller.abort()
  }, [path, key])
  const reload = useCallback(() => setVersion((previous) => previous + 1), [])
  const current = state?.key === key ? state : null
  return {
    payload:
      current?.payload ??
      (keepPrevious && state?.path === path ? state.payload : undefined),
    error: current?.error,
    loading: !current,
    reload,
  }
}
