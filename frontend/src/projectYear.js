export function getReleaseYear(source) {
  if (!source) return null
  if (typeof source.release_year === 'number') return source.release_year

  const period = source.period || source
  if (typeof period.release_year === 'number') return period.release_year
  if (typeof period.academic_year === 'string') {
    const startYear = Number.parseInt(period.academic_year.slice(0, 4), 10)
    if (!Number.isNaN(startYear)) {
      return startYear + (period.semester === 2 ? 1 : 0)
    }
  }
  return null
}
