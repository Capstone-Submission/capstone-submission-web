import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useOutletContext } from 'react-router-dom'
import useApiResource from './useApiResource.js'
import ProjectVideos from './ProjectVideos.jsx'
import { getReleaseYear } from './projectYear.js'
import { Notice, ResourceState } from './admin/components.jsx'

function CatalogSelect({ label, allLabel, options, value, onChange }) {
  const id = useId()
  return (
    <div className="catalog-select">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </div>
  )
}

function CategoryDropdown({ categories, selected, loading, onToggle, onClear }) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const labelId = useId()
  const panelId = useId()

  useEffect(() => {
    if (!open) return undefined

    function handlePointerDown(event) {
      if (!containerRef.current?.contains(event.target)) {
        setOpen(false)
      }
    }
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const selectedNames = categories
    .filter((category) => selected.includes(String(category.id)))
    .map((category) => category.name)

  const summary =
    selectedNames.length === 0
      ? 'All categories'
      : selectedNames.length <= 2
        ? selectedNames.join(', ')
        : `${selectedNames.length} categories selected`

  return (
    <div className="category-dropdown" ref={containerRef}>
      <span className="field-label" id={labelId}>
        Categories
      </span>
      <button
        ref={triggerRef}
        type="button"
        className="category-dropdown-trigger"
        aria-expanded={open}
        aria-controls={panelId}
        aria-labelledby={labelId}
        onClick={() => setOpen((previous) => !previous)}
      >
        <span className="category-dropdown-summary">{summary}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          className={open ? 'is-open' : ''}
        >
          <path d="M5 7.5 10 12.5 15 7.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div
          id={panelId}
          className="category-dropdown-panel"
          role="group"
          aria-labelledby={labelId}
        >
          <div className="category-dropdown-header">
            <span>Select categories</span>
            {selected.length > 0 && (
              <button
                type="button"
                className="category-dropdown-clear"
                onClick={onClear}
              >
                Clear selection
              </button>
            )}
          </div>
          <div className="category-dropdown-list">
            {loading && categories.length === 0 && (
              <p className="category-dropdown-empty">Loading categories…</p>
            )}
            {!loading && categories.length === 0 && (
              <p className="category-dropdown-empty">No categories available.</p>
            )}
            {categories.map((category) => {
              const id = String(category.id)
              return (
                <label key={id} className="category-dropdown-option">
                  <input
                    type="checkbox"
                    checked={selected.includes(id)}
                    onChange={(event) => onToggle(id, event.target.checked)}
                  />
                  <span>{category.name}</span>
                </label>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function ProjectCard({ project, onOpen }) {
  const releaseYear = getReleaseYear(project)
  return (
    <article className="project-card">
      {project.thumbnail_url ? (
        <img
          className="project-image"
          src={project.thumbnail_url}
          alt={`Illustration of ${project.title}`}
          width="720"
          height="405"
          loading="lazy"
        />
      ) : (
        <div className="project-image-placeholder">Image unavailable</div>
      )}
      <div className="project-content">
        <div className="project-meta">
          {releaseYear && <p className="project-year">{releaseYear}</p>}
        </div>
        <h2>{project.title}</h2>
        {project.categories.length > 0 && (
          <ul className="project-categories" aria-label="Project categories">
            {project.categories.map((category) => (
              <li key={category.id} className="project-category-card">
                {category.name}
              </li>
            ))}
          </ul>
        )}
        <p className="project-description">{project.overview}</p>
        <dl className="project-credits">
          <div>
            <dt>Team</dt>
            <dd>
              {project.team_name ||
                project.members.map((member) => member.name).join(', ')}
            </dd>
          </div>
          <div>
            <dt>Advisor</dt>
            <dd>{project.advisor?.name || 'Not assigned'}</dd>
          </div>
        </dl>
        <ProjectVideos project={project} />
        <Link
          className="project-detail-link"
          to={`/proyek/${project.id}`}
          aria-label={`View details for ${project.title}`}
          onClick={() => onOpen(project.id)}
        >
          View details <span aria-hidden="true">→</span>
        </Link>
      </div>
    </article>
  )
}

export default function CatalogPage() {
  const [filters, setFilters] = useOutletContext()
  const { query, selectedCategories, studyProgram, year, page } = filters
  const categories = useApiResource('/public/categories')
  const programs = useApiResource('/public/study-programs')
  const periods = useApiResource('/public/periods')

  const releaseYears = [
    ...new Set(
      (periods.payload?.data || [])
        .map((period) => getReleaseYear(period))
        .filter(Boolean),
    ),
  ]
    .sort((a, b) => b - a)
    .map((value) => ({ id: String(value), name: String(value) }))

  const params = new URLSearchParams({ page: String(page), limit: '12' })
  if (query.trim()) params.set('keyword', query.trim())
  if (selectedCategories.length)
    params.set('category_ids', selectedCategories.join(','))
  if (studyProgram) params.set('study_program_id', studyProgram)
  if (year) params.set('year', year)
  const result = useApiResource(`/public/projects?${params}`)
  const searchInput = useRef(null)
  const grid = useRef(null)
  const location = useLocation()
  const restoredNavigation = useRef(null)

  useEffect(() => {
    if (!result.payload || restoredNavigation.current === location.key) return
    if (filters.returnProject && grid.current) {
      const link = [
        ...grid.current.querySelectorAll('.project-detail-link'),
      ].find(
        (element) => element.pathname === `/proyek/${filters.returnProject}`,
      )
      if (link) {
        link.focus({ preventScroll: true })
        window.scrollTo(0, filters.returnScroll || 0)
      }
    }
    restoredNavigation.current = location.key
  }, [
    result.payload,
    location.key,
    filters.returnProject,
    filters.returnScroll,
  ])

  const isFiltered = Boolean(
    query.trim() || selectedCategories.length || studyProgram || year,
  )

  function updateFilter(name, value) {
    setFilters((previous) => ({
      ...previous,
      [name]: value,
      page: 1,
      returnProject: null,
      returnScroll: 0,
    }))
  }

  function toggleCategory(categoryId, checked) {
    setFilters((previous) => ({
      ...previous,
      page: 1,
      returnProject: null,
      returnScroll: 0,
      selectedCategories: checked
        ? [...previous.selectedCategories, categoryId]
        : previous.selectedCategories.filter((id) => id !== categoryId),
    }))
  }

  function reset() {
    setFilters({
      query: '',
      selectedCategories: [],
      studyProgram: '',
      year: '',
      page: 1,
      returnProject: null,
      returnScroll: 0,
    })
    searchInput.current?.focus()
  }

  return (
    <>
      <h1>Capstone Project Catalog</h1>
      <div className="catalog-toolbar">
        <div className="catalog-search" role="search">
          <label className="field-label" htmlFor="cari-proyek">
            Search projects
          </label>
          <div className="search-field">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
            >
              <circle cx="10.5" cy="10.5" r="5.5" />
              <path d="m15 15 4.5 4.5" strokeLinecap="round" />
            </svg>
            <input
              ref={searchInput}
              id="cari-proyek"
              type="search"
              placeholder="Search by title or overview"
              value={query}
              onChange={(event) => updateFilter('query', event.target.value)}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  updateFilter('query', '')
                  searchInput.current?.focus()
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>
        <CatalogSelect
          label="Study program"
          allLabel="All study programs"
          options={programs.payload?.data || []}
          value={studyProgram}
          onChange={(value) => updateFilter('studyProgram', value)}
        />
        <CategoryDropdown
          categories={categories.payload?.data || []}
          selected={selectedCategories}
          loading={categories.loading}
          onToggle={toggleCategory}
          onClear={() => updateFilter('selectedCategories', [])}
        />
        <CatalogSelect
          label="Year"
          allLabel="All years"
          options={releaseYears}
          value={year}
          onChange={(value) => updateFilter('year', value)}
        />
      </div>
      <Notice
        error={categories.error || programs.error || periods.error}
        retry={() => {
          categories.reload()
          programs.reload()
          periods.reload()
        }}
      />
      <div className="catalog-results">
        <p role="status" aria-atomic="true">
          {result.payload
            ? `${result.payload.pagination.total} projects`
            : result.error
              ? 'Project catalog is unavailable'
              : 'Loading projects…'}
        </p>
        {isFiltered && (
          <button className="reset-filters" type="button" onClick={reset}>
            Reset search and filters
          </button>
        )}
      </div>
      {result.error && <ResourceState resource={result} />}
      {result.payload &&
        (result.payload.data.length ? (
          <div ref={grid} className="project-grid">
            {result.payload.data.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                onOpen={(id) =>
                  setFilters((previous) => ({
                    ...previous,
                    returnProject: id,
                    returnScroll: window.scrollY,
                  }))
                }
              />
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <h2>No projects found</h2>
            <p>Try another keyword or adjust the filters.</p>
          </div>
        ))}
      {result.payload?.pagination.pages > 1 && (
        <nav className="catalog-page-controls" aria-label="Halaman katalog">
          <button
            type="button"
            disabled={page === 1}
            onClick={() =>
              setFilters((previous) => ({
                ...previous,
                page: page - 1,
                returnProject: null,
                returnScroll: 0,
              }))
            }
          >
            Previous
          </button>
          <span>
            Page {page} of {result.payload.pagination.pages}
          </span>
          <button
            type="button"
            disabled={page >= result.payload.pagination.pages}
            onClick={() =>
              setFilters((previous) => ({
                ...previous,
                page: page + 1,
                returnProject: null,
                returnScroll: 0,
              }))
            }
          >
            Next
          </button>
        </nav>
      )}
    </>
  )
}
