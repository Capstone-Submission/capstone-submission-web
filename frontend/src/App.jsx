import { useEffect, useId, useRef, useState } from 'react'
import { Link, Outlet, ScrollRestoration, useLocation, useOutletContext } from 'react-router-dom'
import { categories, publishedProjects } from './projects.js'
import ProjectVideos from './ProjectVideos.jsx'
import './App.css'

const studyPrograms = [...new Set(publishedProjects.flatMap((project) => project.memberStudyPrograms))].sort()
const periods = [...new Set(publishedProjects.map((project) => project.period))].sort().reverse()
const initialFilters = { query: '', selectedCategories: [], studyProgram: '', period: '' }

function CatalogSelect({ label, allLabel, options, value, onChange }) {
  const id = useId()

  return (
    <div className="catalog-select">
      <label className="field-label" htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{allLabel}</option>
        {options.map((option) => <option key={option}>{option}</option>)}
      </select>
    </div>
  )
}

function ProjectCard({ project }) {
  return (
    <article className="project-card">
      <img className="project-image" src={project.image} alt={project.imageAlt} width="720" height="405" loading="lazy" />
      <div className="project-content">
        <div className="project-meta">
          <p className="project-categories">{project.categories.join(', ')}</p>
          <p>{project.period}</p>
        </div>
        <h2>{project.title}</h2>
        <p className="project-description">{project.description}</p>
        <dl className="project-credits">
          <div>
            <dt>Tim</dt>
            <dd>{project.team}</dd>
          </div>
          <div>
            <dt>Dosen pembimbing</dt>
            <dd>{project.advisor}</dd>
          </div>
        </dl>
        <ProjectVideos project={project} />
        <Link className="project-detail-link" to={`/proyek/${project.id}`} aria-label={`Lihat detail ${project.title}`}>
          Lihat detail <span aria-hidden="true">→</span>
        </Link>
      </div>
    </article>
  )
}

export function CatalogPage() {
  const [filters, setFilters] = useOutletContext()
  const { query, selectedCategories, studyProgram, period } = filters
  const searchInput = useRef(null)
  const normalizedQuery = query.trim().toLocaleLowerCase('id-ID')
  const isFiltered = Boolean(normalizedQuery || selectedCategories.length || studyProgram || period)
  const matchingProjects = publishedProjects.filter((project) =>
    (project.title.toLocaleLowerCase('id-ID').includes(normalizedQuery)
      || project.description.toLocaleLowerCase('id-ID').includes(normalizedQuery))
    && (!studyProgram || project.memberStudyPrograms.includes(studyProgram))
    && (!period || project.period === period)
    && (!selectedCategories.length || selectedCategories.some((category) => project.categories.includes(category))),
  )

  function updateFilter(filter, value) {
    setFilters((previous) => ({ ...previous, [filter]: value }))
  }

  function toggleCategory(category, checked) {
    setFilters((previous) => ({
      ...previous,
      selectedCategories: checked
        ? [...previous.selectedCategories, category]
        : previous.selectedCategories.filter((value) => value !== category),
    }))
  }

  function clearSearch() {
    updateFilter('query', '')
    searchInput.current?.focus()
  }

  function resetFilters() {
    setFilters(initialFilters)
    searchInput.current?.focus()
  }

  return (
    <>
      <h1>Katalog Proyek Capstone</h1>

      <div className="catalog-toolbar">
        <div className="catalog-search" role="search">
          <label className="field-label" htmlFor="cari-proyek">Cari proyek</label>
          <div className="search-field">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
              <circle cx="10.5" cy="10.5" r="5.5" />
              <path d="m15 15 4.5 4.5" strokeLinecap="round" />
            </svg>
            <input
              ref={searchInput}
              id="cari-proyek"
              type="search"
              placeholder="Cari judul atau ringkasan"
              value={query}
              onChange={(event) => updateFilter('query', event.target.value)}
            />
            {query && <button type="button" aria-label="Hapus pencarian" onClick={clearSearch}>Hapus</button>}
          </div>
        </div>
        <CatalogSelect label="Program studi" allLabel="Semua prodi" options={studyPrograms} value={studyProgram} onChange={(value) => updateFilter('studyProgram', value)} />
        <CatalogSelect label="Periode" allLabel="Semua periode" options={periods} value={period} onChange={(value) => updateFilter('period', value)} />
        <fieldset className="category-filter">
          <legend className="field-label">Kategori</legend>
          <div className="category-options">
            {categories.map((category) => (
              <label key={category}>
                <input
                  type="checkbox"
                  checked={selectedCategories.includes(category)}
                  onChange={(event) => toggleCategory(category, event.target.checked)}
                />
                {category}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="catalog-results">
        <div className="catalog-status">
          <p role="status" aria-atomic="true">
            {isFiltered ? `${matchingProjects.length} dari ${publishedProjects.length} proyek` : `${publishedProjects.length} proyek`}
          </p>
          <p className="sample-note">Data dan gambar contoh</p>
        </div>
        {isFiltered && <button className="reset-filters" type="button" onClick={resetFilters}>Reset pencarian dan filter</button>}
      </div>

      {matchingProjects.length > 0 ? (
        <div className="project-grid">
          {matchingProjects.map((project) => <ProjectCard key={project.id} project={project} />)}
        </div>
      ) : (
        <div className="empty-state">
          <h2>Proyek tidak ditemukan</h2>
          <p>Coba kata kunci lain atau ubah filter.</p>
        </div>
      )}
    </>
  )
}

function getStoredUser() {
  try {
    const raw = localStorage.getItem('auth_user')
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function App() {
  const filters = useState(initialFilters)
  const { pathname } = useLocation()
  const previousPath = useRef(pathname)
  const main = useRef(null)
  const user = getStoredUser()

  function handleLogout() {
    localStorage.removeItem('auth_user')
    localStorage.removeItem('auth_token')
    window.location.reload()
  }

  useEffect(() => {
    if (previousPath.current === pathname) return

    const projectLink = pathname === '/'
      ? [...main.current.querySelectorAll('.project-detail-link')].find((link) => link.pathname === previousPath.current)
      : null
    const destination = projectLink ?? main.current
    destination.focus({ preventScroll: true })
    previousPath.current = pathname
  }, [pathname])

  return (
    <>
      <a className="skip-link" href="#katalog">Lewati ke konten utama</a>
      <header className="site-header" id="atas">
        <div className="container masthead">
          <img src="/president-university.jpg" width="76" height="76" alt="" />
          <div className="masthead-name">
            <p>President University</p>
            <p lang="en">Faculty of Artificial Intelligence and Smart Manufacturing</p>
          </div>
          <nav className="masthead-nav" aria-label="Navigasi utama">
            {pathname === '/login' ? (
              <Link className="masthead-action" to="/">Projects</Link>
            ) : user ? (
              <>
                <span className="masthead-user">{user.name || user.identifier || user.id}</span>
                <button className="masthead-action" type="button" onClick={handleLogout}>
                  Log out
                </button>
              </>
            ) : (
              <Link className="masthead-action" to="/login">Log in</Link>
            )}
          </nav>
        </div>
      </header>

      <main ref={main} className="container catalog" id="katalog" tabIndex={-1}>
        <Outlet context={filters} />
      </main>

      {pathname !== '/login' && (
        <footer className="site-footer">
          <div className="container footer-content">
            <a href="#atas">Kembali ke atas</a>
          </div>
        </footer>
      )}
      <ScrollRestoration getKey={(location) => location.pathname === '/' ? '/' : location.key} />
    </>
  )
}

export default App
