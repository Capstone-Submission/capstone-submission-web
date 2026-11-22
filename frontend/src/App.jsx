import { useEffect, useRef, useState } from 'react'
import { Link, Outlet, ScrollRestoration, useLocation } from 'react-router-dom'
import './App.css'

function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem('auth_user') || 'null')
  } catch {
    return null
  }
}

export default function App() {
  const filters = useState({
    query: '',
    selectedCategories: [],
    studyProgram: '',
    period: '',
    page: 1,
  })
  const { pathname } = useLocation()
  const previousPath = useRef(pathname)
  const main = useRef(null)
  const user = getStoredUser()
  const adminPage = pathname.startsWith('/admin')

  function handleLogout() {
    localStorage.removeItem('auth_user')
    localStorage.removeItem('auth_token')
    window.location.reload()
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
      <ScrollRestoration
        getKey={(location) => (location.pathname === '/' ? '/' : location.key)}
      />
    </>
  )
}
