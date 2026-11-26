import { useEffect, useId, useRef, useState } from 'react'
import {
  Link,
  Outlet,
  ScrollRestoration,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { apiRequest } from './api.js'
import './App.css'

function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem('auth_user') || 'null')
  } catch {
    return null
  }
}

function ChangePasswordModal({ onClose, onChanged }) {
  const dialog = useRef(null)
  const titleId = useId()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])

  async function submit(event) {
    event.preventDefault()
    setError('')

    if (!currentPassword) {
      setError('Current password is required.')
      return
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('New password confirmation does not match.')
      return
    }

    setBusy(true)
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: {
          current_password: currentPassword,
          new_password: newPassword,
        },
      })
      onChanged()
    } catch (failure) {
      setError(failure.message || 'Failed to update password.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="app-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <div className="app-dialog-header">
        <h2 id={titleId}>Change password</h2>
        <button
          type="button"
          className="app-dialog-close"
          disabled={busy}
          onClick={onClose}
        >
          Close
        </button>
      </div>
      <form className="login-form" onSubmit={submit} noValidate>
        {error && (
          <div className="login-alert" role="alert">
            {error}
          </div>
        )}
        <div>
          <label className="field-label" htmlFor="current-password">
            Current password
          </label>
          <input
            id="current-password"
            type="password"
            className="login-input"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            required
          />
        </div>
        <div>
          <label className="field-label" htmlFor="new-password">
            New password
          </label>
          <input
            id="new-password"
            type="password"
            className="login-input"
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            required
          />
        </div>
        <div>
          <label className="field-label" htmlFor="confirm-new-password">
            Confirm new password
          </label>
          <input
            id="confirm-new-password"
            type="password"
            className="login-input"
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            required
          />
        </div>
        <div className="app-dialog-actions">
          <button
            type="button"
            className="masthead-action"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="login-submit app-dialog-submit"
            disabled={busy}
          >
            {busy ? 'Saving...' : 'Save password'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

export default function App() {
  const filters = useState({
    query: '',
    selectedCategories: [],
    studyProgram: '',
    year: '',
    page: 1,
  })
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const previousPath = useRef(pathname)
  const main = useRef(null)
  const [, setAuthVersion] = useState(0)
  const [changingPassword, setChangingPassword] = useState(false)
  const user = getStoredUser()
  const adminPage = pathname.startsWith('/admin')

  async function handleLogout() {
    try {
      await apiRequest('/auth/logout', { method: 'POST' })
    } catch {
      // Clear local session even if token already expired.
    } finally {
      localStorage.removeItem('auth_user')
      localStorage.removeItem('auth_token')
      setAuthVersion((version) => version + 1)
      navigate(adminPage ? '/login' : '/', { replace: true })
    }
  }

  function handlePasswordChanged() {
    localStorage.removeItem('auth_user')
    localStorage.removeItem('auth_token')
    setAuthVersion((version) => version + 1)
    setChangingPassword(false)
    navigate('/login', {
      replace: true,
      state: { notice: 'Password updated. Please log in with your new password.' },
    })
  }

  useEffect(() => {
    if (previousPath.current === pathname) return
    const projectLink =
      pathname === '/'
        ? [...main.current.querySelectorAll('.project-detail-link')].find(
            (link) => link.pathname === previousPath.current,
          )
        : null
    const destination = projectLink ?? main.current
    destination.focus({ preventScroll: true })
    previousPath.current = pathname
  }, [pathname])

  return (
    <>
      <a className="skip-link" href="#katalog">
        Lewati ke konten utama
      </a>
      <header className="site-header" id="atas">
        <div className="container masthead">
          <img src="/president-university.jpg" width="76" height="76" alt="" />
          <div className="masthead-name">
            <p>President University</p>
            <p lang="en">
              Faculty of Artificial Intelligence and Smart Manufacturing
            </p>
          </div>
          <nav className="masthead-nav" aria-label="Navigasi utama">
            {pathname === '/login' ? (
              <Link className="masthead-action" to="/">
                Projects
              </Link>
            ) : user ? (
              <>
                {user.role === 'super_admin' && (
                  <Link
                    className="masthead-action"
                    to={adminPage ? '/' : '/admin/users'}
                  >
                    {adminPage ? 'Katalog' : 'Super Admin'}
                  </Link>
                )}
                <span className="masthead-user">
                  {user.name || user.identifier || user.id}
                </span>
                <button
                  className="masthead-action"
                  type="button"
                  onClick={() => setChangingPassword(true)}
                >
                  Ubah password
                </button>
                <button
                  className="masthead-action"
                  type="button"
                  onClick={handleLogout}
                >
                  Log out
                </button>
              </>
            ) : (
              <Link className="masthead-action" to="/login">
                Log in
              </Link>
            )}
          </nav>
        </div>
      </header>
      <main
        ref={main}
        className={`container catalog${adminPage ? ' admin-catalog' : ''}`}
        id="katalog"
        tabIndex={-1}
      >
        <Outlet context={filters} />
      </main>
      {pathname !== '/login' && (
        <footer className="site-footer">
          <div className="container footer-content">
            <a href="#atas">Kembali ke atas</a>
          </div>
        </footer>
      )}
      {changingPassword && (
        <ChangePasswordModal
          onClose={() => setChangingPassword(false)}
          onChanged={handlePasswordChanged}
        />
      )}
      <ScrollRestoration
        getKey={(location) => (location.pathname === '/' ? '/' : location.key)}
      />
    </>
  )
}
