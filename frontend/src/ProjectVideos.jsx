function publicVideoUrl(value) {
  if (!value || !URL.canParse(value)) return null

  const url = new URL(value)
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
}

export default function ProjectVideos({ project }) {
  const youtubeUrl = publicVideoUrl(project.youtube_url ?? project.youtubeUrl)
  const form4VideoUrl = publicVideoUrl(project.form4_video_url ?? project.form4VideoUrl)

  if (!youtubeUrl && !form4VideoUrl) return null

  return (
    <ul className="project-videos" aria-label="Video proyek">
      {youtubeUrl && <li><a href={youtubeUrl}>Video YouTube</a></li>}
      {form4VideoUrl && <li><a href={form4VideoUrl}>Video Form 4</a></li>}
    </ul>
  )
}
