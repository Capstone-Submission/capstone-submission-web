import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

function EyeIcon({ visible }) {
  return visible ? (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
      <path d="M3 3l18 18" strokeLinecap="round" />
      <path d="M10.58 10.58a2 2 0 0 0 2.83 2.83" strokeLinecap="round" />
      <path d="M9.36 5.36A10.7 10.7 0 0 1 12 5c5.52 0 9.27 4.2 10 7-.35 1.32-1.26 3.06-2.73 4.47" strokeLinecap="round" />
      <path d="M6.61 6.61C4.3 8.15 2.74 10.37 2 12c.73 2.8 4.48 7 10 7 1.67 0 3.21-.39 4.56-1.03" strokeLinecap="round" />
    </svg>
  ) : (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
      <path d="M2 12s3.75-7 10-7 10 7 10 7-3.75 7-10 7-10-7-10-7Z" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

export default function Login() {
  const navigate = useNavigate()
  const location = useLocation()

  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState({})
  const [serverError, setServerError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const noticeMessage =
    typeof location.state?.notice === 'string' ? location.state.notice : ''

  useEffect(() => {
    const previousTitle = document.title
    document.title = 'Log in | President University'
    return () => { document.title = previousTitle }
  }, [])

  function validate() {
    const errors = {}
    if (!identifier.trim()) {
      errors.identifier = 'Student or staff ID is required.'
    }
    if (!password) {
      errors.password = 'Password is required.'
    }
    return errors
  }

  function clearFieldError(field) {
    if (fieldErrors[field]) {
      setFieldErrors((previous) => ({ ...previous, [field]: undefined }))
    }
    if (serverError) {
      setServerError('')
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setServerError('')

    const errors = validate()
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    setIsSubmitting(true)

    try {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:4000'
      const response = await fetch(`${apiUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
        }),
      })

      const data = await response.json().catch(() => ({}))

      if (!response.ok) {
        setServerError(data.message || data.error || 'Invalid ID or password.')
        return
      }

      const token = data.token || data.accessToken
      if (token) {
        localStorage.setItem('auth_token', token)
      }
      if (data.user) {
        localStorage.setItem('auth_user', JSON.stringify(data.user))
      }

      const requested = location.state?.from
      const destination = typeof requested === 'string' && requested.startsWith('/admin/')
        ? requested : data.user?.role === 'super_admin' ? '/admin/users' : '/'
      navigate(destination, { replace: true })
    } catch {
      setServerError('Unable to reach the authentication server. Make sure the backend service is running.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <section className="login-page" aria-labelledby="login-heading">
      <div className="login-card">
        <h1 className="login-title" id="login-heading">Log in</h1>
        <p className="login-subtitle">Use your student or staff ID to continue.</p>

        {noticeMessage && !serverError && (
          <div className="login-info" role="status">
            {noticeMessage}
          </div>
        )}

        {serverError && (
          <div className="login-alert" role="alert">
            {serverError}
          </div>
        )}

        <form className="login-form" onSubmit={handleSubmit} noValidate>
          <div className="login-field">
            <label className="field-label" htmlFor="login-identifier">
              Student or staff ID
            </label>
            <input
              id="login-identifier"
              name="identifier"
              type="text"
              autoComplete="username"
              autoFocus
              placeholder="Enter your ID"
              value={identifier}
              onChange={(event) => {
                setIdentifier(event.target.value)
                clearFieldError('identifier')
              }}
              aria-invalid={Boolean(fieldErrors.identifier)}
              aria-describedby={fieldErrors.identifier ? 'identifier-error' : undefined}
              className={fieldErrors.identifier ? 'login-input is-invalid' : 'login-input'}
            />
            {fieldErrors.identifier && (
              <p className="field-error" id="identifier-error" role="alert">
                {fieldErrors.identifier}
              </p>
            )}
          </div>

          <div className="login-field">
            <label className="field-label" htmlFor="login-password">
              Password
            </label>
            <div className="password-field">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value)
                  clearFieldError('password')
                }}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? 'password-error' : undefined}
                className={fieldErrors.password ? 'login-input is-invalid' : 'login-input'}
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword((previous) => !previous)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                <EyeIcon visible={showPassword} />
              </button>
            </div>
            {fieldErrors.password && (
              <p className="field-error" id="password-error" role="alert">
                {fieldErrors.password}
              </p>
            )}
          </div>

          <button className="login-submit" type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Logging in...' : 'Log in'}
          </button>
        </form>

        <p className="login-note">
          Forgot your password? Ask the Super Admin to reset it.
        </p>
      </div>
    </section>
  )
}
