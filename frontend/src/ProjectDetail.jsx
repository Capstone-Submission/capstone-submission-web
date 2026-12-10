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
          : 'Project details | President University'}
      </title>
      <Link className="catalog-return" to="/">
        <span aria-hidden="true">←</span> Back to catalog
      </Link>
      {result.loading && <p role="status">Loading project details…</p>}
      {unavailable && (
        <>
          <h1>Project not found</h1>
          <p className="detail-unavailable">
            This project is not available in the public catalog.
          </p>
        </>
      )}
      {!unavailable && <Notice error={result.error} retry={result.reload} />}
      {project && (
        <>
          <h1>{project.title}</h1>
          <div className="detail-meta">
            {project.categories.length > 0 && (
              <ul className="project-categories" aria-label="Project categories">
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
                  alt={`Illustration of ${project.title}`}
                  width="720"
                  height="405"
                  fetchPriority="high"
                />
              ) : (
                <div className="project-image-placeholder">
                  Image unavailable
                </div>
              )}
            </figure>
            <aside
              className="detail-information"
              aria-labelledby="project-information"
            >
              <h2 id="project-information">Project information</h2>
              <dl>
                <div>
                  <dt>Team</dt>
                  <dd>{project.team_name || 'Not specified'}</dd>
                </div>
                <div>
                  <dt>Advisor</dt>
                  <dd>{project.advisor?.name || 'Not assigned'}</dd>
                </div>
                <div>
                  <dt>Study program</dt>
                  <dd>
                    {[
                      ...new Set(
                        project.members
                          .map((member) => member.study_program?.name)
                          .filter(Boolean),
                      ),
                    ].join(', ') || 'Not specified'}
                  </dd>
                </div>
              </dl>
              <ProjectVideos project={project} />
              {project.title.startsWith('[DEMO]') && (
                <p className="detail-sample">Sample data</p>
              )}
            </aside>
            <div className="detail-story">
              <section>
                <h2>Overview</h2>
                <p>{project.overview || 'No overview available.'}</p>
              </section>
              <section>
                <h2>Comments</h2>
                <Notice error={comments.error} retry={comments.reload} />
                {comments.loading && <p role="status">Loading comments…</p>}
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
                    <p>No comments yet.</p>
                  ))}
                {comments.payload?.pagination.pages > 1 && (
                  <nav
                    className="catalog-page-controls"
                    aria-label="Comment pages"
                  >
                    <button
                      type="button"
                      disabled={commentPage === 1}
                      onClick={() =>
                        setCommentPaging({ projectId, page: commentPage - 1 })
                      }
                    >
                      Previous
                    </button>
                    <span>Page {commentPage}</span>
                    <button
                      type="button"
                      disabled={
                        commentPage >= comments.payload.pagination.pages
                      }
                      onClick={() =>
                        setCommentPaging({ projectId, page: commentPage + 1 })
                      }
                    >
                      Next
                    </button>
                  </nav>
                )}
              </section>
              <section>
                <h2>Team members</h2>
                <ul className="detail-members">
                  {project.members.map((member, index) => (
                    <li key={index}>
                      {member.name}
                      {member.is_leader ? ' — Team leader' : ''}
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
