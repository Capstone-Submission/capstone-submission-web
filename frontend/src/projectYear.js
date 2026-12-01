export function getReleaseYear(source) {
  if (!source) return null
  if (typeof source.release_year === 'number') return source.release_year

  const period = source.period || source
  if (typeof period.release_year === 'number') return period.release_year
  if (typeof period.academic_year === 'string') {
    const endYear = Number.parseInt(period.academic_year.slice(5), 10)
    if (!Number.isNaN(endYear)) return endYear
  }
  return null
}
