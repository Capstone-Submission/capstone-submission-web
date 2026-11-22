import { useEffect, useId, useRef } from 'react'
import { Link, useLocation, useOutletContext } from 'react-router-dom'
import useApiResource from './useApiResource.js'
import ProjectVideos from './ProjectVideos.jsx'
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

function ProjectCard({ project, onOpen }) {
  return (
    <article className="project-card">
      {project.thumbnail_url ? (
        <img
          className="project-image"
          src={project.thumbnail_url}
          alt={`Ilustrasi ${project.title}`}
          width="720"
          height="405"
          loading="lazy"
        />
      ) : (
        <div className="project-image-placeholder">Gambar belum tersedia</div>
      )}
      <div className="project-content">
        <div className="project-meta">
          <p className="project-categories">
            {project.categories.map((category) => category.name).join(', ')}
          </p>
          <p>
            {project.period.academic_year}{' '}
            {project.period.semester === 1 ? 'Ganjil' : 'Genap'}
          </p>
        </div>
        <h2>{project.title}</h2>
        <p className="project-description">{project.overview}</p>
        <dl className="project-credits">
          <div>
            <dt>Tim</dt>
            <dd>
              {project.team_name ||
                project.members.map((member) => member.name).join(', ')}
            </dd>
          </div>
          <div>
            <dt>Dosen pembimbing</dt>
            <dd>{project.advisor?.name || 'Belum ditentukan'}</dd>
          </div>
        </dl>
        <ProjectVideos project={project} />
        <Link
          className="project-detail-link"
          to={`/proyek/${project.id}`}
          aria-label={`Lihat detail ${project.title}`}
          onClick={() => onOpen(project.id)}
        >
          Lihat detail <span aria-hidden="true">→</span>
        </Link>
      </div>
    </article>
  )
}

export default function CatalogPage() {
  const [filters, setFilters] = useOutletContext()
  const { query, selectedCategories, studyProgram, period, page } = filters
  const categories = useApiResource('/public/categories')
  const programs = useApiResource('/public/study-programs')
  const periods = useApiResource('/public/periods')
  const params = new URLSearchParams({ page: String(page), limit: '12' })
  if (query.trim()) params.set('keyword', query.trim())
  if (selectedCategories.length)
    params.set('category_ids', selectedCategories.join(','))
  if (studyProgram) params.set('study_program_id', studyProgram)
  if (period) params.set('period_id', period)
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
    query || selectedCategories.length || studyProgram || period,
  )

  function updateFilter(name, value) {
    setFilters((previous) => ({ ...previous, [name]: value, page: 1 }))
  }
  function reset() {
    setFilters({
      query: '',
      selectedCategories: [],
      studyProgram: '',
      period: '',
      page: 1,
    })
    searchInput.current?.focus()
  }

  return (
    <>
      <h1>Katalog Proyek Capstone</h1>
      <div className="catalog-toolbar">
        <div className="catalog-search" role="search">
          <label className="field-label" htmlFor="cari-proyek">
            Cari proyek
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
              placeholder="Cari judul atau ringkasan"
              value={query}
              onChange={(event) => updateFilter('query', event.target.value)}
            />
            {query && (
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => {
                  updateFilter('query', '')
                  searchInput.current?.focus()
                }}
              >
                Hapus
              </button>
            )}
          </div>
        </div>
        <CatalogSelect
          label="Program studi"
          allLabel="Semua prodi"
          options={programs.payload?.data || []}
          value={studyProgram}
          onChange={(value) => updateFilter('studyProgram', value)}
        />
        <CatalogSelect
          label="Periode"
          allLabel="Semua periode"
          options={(periods.payload?.data || []).map((value) => ({
            id: value.id,
            name: `${value.academic_year} ${value.semester === 1 ? 'Ganjil' : 'Genap'}`,
          }))}
          value={period}
          onChange={(value) => updateFilter('period', value)}
        />
        <fieldset className="category-filter">
          <legend className="field-label">Kategori</legend>
          <div className="category-options">
            {categories.payload?.data.map((category) => (
              <label key={category.id}>
                <input
                  type="checkbox"
                  checked={selectedCategories.includes(category.id)}
                  onChange={(event) =>
                    setFilters((previous) => ({
                      ...previous,
                      page: 1,
                      selectedCategories: event.target.checked
                        ? [...previous.selectedCategories, category.id]
                        : previous.selectedCategories.filter(
                            (id) => id !== category.id,
                          ),
                    }))
                  }
                />
                {category.name}
              </label>
            ))}
          </div>
        </fieldset>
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
            ? `${result.payload.pagination.total} proyek`
            : result.error
              ? 'Katalog belum tersedia'
              : 'Memuat proyek…'}
        </p>
        {isFiltered && (
          <button className="reset-filters" type="button" onClick={reset}>
            Reset pencarian dan filter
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
            <h2>Proyek tidak ditemukan</h2>
            <p>Coba kata kunci lain atau ubah filter.</p>
          </div>
        ))}
      {result.payload?.pagination.pages > 1 && (
        <nav className="catalog-page-controls" aria-label="Halaman katalog">
          <button
            type="button"
            disabled={page === 1}
            onClick={() =>
              setFilters((previous) => ({ ...previous, page: page - 1 }))
            }
          >
            Sebelumnya
          </button>
          <span>
            Halaman {page} dari {result.payload.pagination.pages}
          </span>
          <button
            type="button"
            disabled={page >= result.payload.pagination.pages}
            onClick={() =>
              setFilters((previous) => ({ ...previous, page: page + 1 }))
            }
          >
            Berikutnya
          </button>
        </nav>
      )}
    </>
  )
}
