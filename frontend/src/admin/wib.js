const WIB_OFFSET_MS = 7 * 60 * 60 * 1000

export function formatWibDate(isoValue) {
  if (!isoValue) return 'Belum ditentukan'
  const formatted = new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(isoValue))
  return `${formatted} WIB`
}

export function isoToWibInput(isoValue) {
  if (!isoValue) return ''
  const wibDate = new Date(new Date(isoValue).getTime() + WIB_OFFSET_MS)
  return wibDate.toISOString().slice(0, 16)
}

export function wibInputToIso(inputValue) {
  if (!inputValue) return null
  return new Date(`${inputValue}:00+07:00`).toISOString()
}
