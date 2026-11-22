import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import useApiResource from './useApiResource.js'
import ProjectVideos from './ProjectVideos.jsx'
import { getReleaseYear } from './projectYear.js'
import { Notice } from './admin/components.jsx'

export default function ProjectDetail() {
  const { projectId } = useParams()
  const [commentPaging, setCommentPaging] = useState({ projectId, page: 1 })
  const commentPage =
    commentPaging.projectId === projectId ? commentPaging.page : 1
  const comments = useApiResource(
    `/public/projects/${projectId || '0'}/comments?page=${commentPage}`,
  )
  const result = useApiResource(`/public/projects/${projectId || '0'}`)
  const project = result.payload?.data
  const unavailable = result.error && [400, 404].includes(result.error.status)
  return (
    <article className="project-detail">
      <title>
        {project
          ? `${project.title} | President University`
          : 'Detail proyek | President University'}
      </title>
      <Link className="catalog-return" to="/">
        <span aria-hidden="true">←</span> Kembali ke katalog
      </Link>
      {result.loading && <p role="status">Memuat detail proyek…</p>}
      {unavailable && (
        <>
          <h1>Proyek tidak ditemukan</h1>
          <p className="detail-unavailable">
            Proyek ini tidak tersedia di katalog publik.
          </p>
        </>
      )}
      {!unavailable && <Notice error={result.error} retry={result.reload} />}
      {project && (
        <>
          <h1>{project.title}</h1>
          <div className="detail-meta">
            {project.categories.length > 0 && (
              <ul className="project-categories" aria-label="Kategori proyek">
                {project.categories.map((category) => (
                  <li key={category.id} className="project-category-card">
                    {category.name}
                  </li>
                ))}
              </ul>
            )}
            {getReleaseYear(project) && (
              <p className="project-year">{getReleaseYear(project)}</p>
            )}
          </div>
          <div className="detail-layout">
            <figure className="detail-image">
              {project.thumbnail_url ? (
                <img
                  className="project-image"
                  src={project.thumbnail_url}
                  alt={`Ilustrasi ${project.title}`}
                  width="720"
                  height="405"
                  fetchPriority="high"
                />
              ) : (
                <div className="project-image-placeholder">
                  Gambar belum tersedia
                </div>
              )}
            </figure>
            <aside
              className="detail-information"
              aria-labelledby="project-information"
            >
              <h2 id="project-information">Informasi proyek</h2>
              <dl>
                <div>
                  <dt>Tim</dt>
                  <dd>{project.team_name || 'Belum ditentukan'}</dd>
                </div>
                <div>
                  <dt>Dosen pembimbing</dt>
                  <dd>{project.advisor?.name || 'Belum ditentukan'}</dd>
                </div>
                <div>
                  <dt>Program studi</dt>
                  <dd>
                    {[
                      ...new Set(
                        project.members
                          .map((member) => member.study_program?.name)
                          .filter(Boolean),
                      ),
                    ].join(', ') || 'Belum ditentukan'}
                  </dd>
                </div>
              </dl>
              <ProjectVideos project={project} />
              {project.title.startsWith('[DEMO]') && (
                <p className="detail-sample">Data contoh</p>
              )}
            </aside>
            <div className="detail-story">
              <section>
                <h2>Ringkasan</h2>
                <p>{project.overview || 'Ringkasan belum tersedia.'}</p>
              </section>
              <section>
                <h2>Komentar</h2>
                <Notice error={comments.error} retry={comments.reload} />
                {comments.loading && <p role="status">Memuat komentar…</p>}
                {comments.payload &&
                  (comments.payload.data.length ? (
                    <ul className="detail-comments">
                      {comments.payload.data.map((comment) => (
                        <li key={comment.id}>
                          <strong>{comment.author_name}</strong>
                          <p>{comment.body}</p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>Belum ada komentar.</p>
                  ))}
                {comments.payload?.pagination.pages > 1 && (
                  <nav
                    className="catalog-page-controls"
                    aria-label="Halaman komentar"
                  >
                    <button
                      type="button"
                      disabled={commentPage === 1}
                      onClick={() =>
                        setCommentPaging({ projectId, page: commentPage - 1 })
                      }
                    >
                      Sebelumnya
                    </button>
                    <span>Halaman {commentPage}</span>
                    <button
                      type="button"
                      disabled={
                        commentPage >= comments.payload.pagination.pages
                      }
                      onClick={() =>
                        setCommentPaging({ projectId, page: commentPage + 1 })
                      }
                    >
                      Berikutnya
                    </button>
                  </nav>
                )}
              </section>
              <section>
                <h2>Anggota tim</h2>
                <ul className="detail-members">
                  {project.members.map((member, index) => (
                    <li key={index}>
                      {member.name}
                      {member.is_leader ? ' — Ketua tim' : ''}
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </div>
        </>
      )}
    </article>
  )
}
