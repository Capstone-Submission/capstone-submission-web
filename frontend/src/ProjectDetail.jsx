import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { publishedProjects } from './projects.js'
import ProjectVideos from './ProjectVideos.jsx'

export default function ProjectDetail() {
  const { projectId } = useParams()
  const project = publishedProjects.find(({ id }) => id === projectId)
  const title = project?.title ?? 'Proyek tidak ditemukan'

  useEffect(() => {
    const previousTitle = document.title
    document.title = `${title} | President University`
    return () => { document.title = previousTitle }
  }, [title])

  return (
    <article className="project-detail">
      <Link className="catalog-return" to="/">
        <span aria-hidden="true">←</span> Kembali ke katalog
      </Link>

      <h1>{title}</h1>
      {project ? (
        <>
          <div className="detail-meta">
            <p className="project-categories">{project.categories.join(', ')}</p>
            <p>{project.period}</p>
          </div>

          <div className="detail-layout">
            <figure className="detail-image">
              <img className="project-image" src={project.image} alt={project.imageAlt} width="720" height="405" fetchPriority="high" />
              <figcaption>Gambar ilustrasi proyek</figcaption>
            </figure>

            <aside className="detail-information" aria-labelledby="project-information">
              <h2 id="project-information">Informasi proyek</h2>
              <dl>
                <div>
                  <dt>Tim</dt>
                  <dd>{project.team}</dd>
                </div>
                <div>
                  <dt>Dosen pembimbing</dt>
                  <dd>{project.advisor}</dd>
                </div>
                <div>
                  <dt>Program studi</dt>
                  <dd>{project.memberStudyPrograms.join(', ')}</dd>
                </div>
              </dl>
              <ProjectVideos project={project} />
              <p className="detail-sample">Data contoh</p>
            </aside>

            <div className="detail-story">
              <section>
                <h2>Ringkasan</h2>
                <p>{project.description}</p>
              </section>
              {project.approach && (
                <section>
                  <h2>Cara kerja</h2>
                  <p>{project.approach}</p>
                </section>
              )}
              {project.testing && (
                <section>
                  <h2>Rencana pengujian</h2>
                  <p>{project.testing}</p>
                </section>
              )}
            </div>
          </div>
        </>
      ) : (
        <p className="detail-unavailable">Proyek ini tidak tersedia di katalog publik.</p>
      )}
    </article>
  )
}
