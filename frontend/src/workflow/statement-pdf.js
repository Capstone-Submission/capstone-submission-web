import { PDFDocument, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import regularUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf?url'
import boldUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf?url'

async function asset(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Aset surat tidak dapat dimuat. Coba lagi.')
  return response.arrayBuffer()
}

export async function createStatementPdf({ project, city, date, declaration }) {
  const [regular, bold, logo] = await Promise.all([
    asset(regularUrl),
    asset(boldUrl),
    asset('/president-university.jpg'),
  ])
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const font = await pdf.embedFont(regular, { subset: true })
  const heading = await pdf.embedFont(bold, { subset: true })
  const image = await pdf.embedJpg(logo)
  pdf.setTitle(`Surat Pernyataan - ${project.team_name || project.title}`)
  pdf.setAuthor('President University - Capstone Submission')
  const ink = rgb(0.157, 0.157, 0.157),
    blue = rgb(0.231, 0.349, 0.596)
  const margin = 52,
    bodyWidth = 491
  let page, y
  function newPage() {
    page = pdf.addPage([595.28, 841.89])
    y = 782
  }
  function ensure(height) {
    if (y - height < 65) newPage()
  }
  function paragraph(
    text,
    { size = 11, face = font, gap = 10, indent = 0, width = bodyWidth } = {},
  ) {
    const lines = []
    for (const block of String(text).split('\n')) {
      let line = ''
      for (const word of block.split(/\s+/)) {
        if (!word) continue
        if (face.widthOfTextAtSize(word, size) > width) {
          if (line) lines.push(line)
          let fragment = ''
          for (const char of word) {
            if (face.widthOfTextAtSize(fragment + char, size) > width) {
              lines.push(fragment)
              fragment = ''
            }
            fragment += char
          }
          line = fragment
        } else if (
          line &&
          face.widthOfTextAtSize(`${line} ${word}`, size) > width
        ) {
          lines.push(line)
          line = word
        } else line = line ? `${line} ${word}` : word
      }
      lines.push(line)
    }
    for (const line of lines) {
      ensure(size * 1.55)
      page.drawText(line, {
        x: margin + indent,
        y,
        size,
        font: face,
        color: ink,
      })
      y -= size * 1.55
    }
    y -= gap
  }
  newPage()
  page.drawImage(image, { x: margin, y: 732, width: 60, height: 60 })
  page.drawText('PRESIDENT UNIVERSITY', {
    x: 128,
    y: 770,
    size: 16,
    font: heading,
    color: blue,
  })
  page.drawText('Faculty of Artificial Intelligence', {
    x: 128,
    y: 749,
    size: 10,
    font,
    color: ink,
  })
  page.drawText('and Smart Manufacturing', {
    x: 128,
    y: 734,
    size: 10,
    font,
    color: ink,
  })
  page.drawLine({
    start: { x: margin, y: 717 },
    end: { x: 543, y: 717 },
    thickness: 1.3,
    color: blue,
  })
  y = 687
  paragraph('SURAT PERNYATAAN PROYEK CAPSTONE', {
    face: heading,
    size: 14,
    gap: 5,
  })
  paragraph('Draft untuk diperiksa dan ditandatangani oleh anggota kelompok.', {
    size: 9,
    gap: 20,
  })
  paragraph('Judul proyek', { face: heading, gap: 0 })
  paragraph(project.title)
  paragraph(`Kelompok: ${project.team_name || '-'}`)
  paragraph(`Advisor: ${project.advisor?.name || '-'}`)
  paragraph(
    `Periode: ${project.period.academic_year} / Semester ${project.period.semester}`,
  )
  paragraph('Anggota kelompok', { face: heading, gap: 3 })
  project.members.forEach((member, index) =>
    paragraph(
      `${index + 1}. ${member.name} (${member.student_staff_id})${member.is_leader ? ' - Ketua' : ''}\n${member.study_program?.name || 'Program studi belum ditentukan'}`,
      { indent: 8, width: bodyWidth - 8, gap: 5 },
    ),
  )
  y -= 10
  paragraph(declaration, { gap: 16 })
  paragraph(
    `Demikian pernyataan ini kami buat untuk keperluan pengumpulan proyek capstone.`,
  )
  const formattedDate = new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'long',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(`${date}T12:00:00+07:00`))
  ensure(60)
  paragraph(`${city}, ${formattedDate}`, { gap: 16 })
  paragraph('Tanda tangan anggota kelompok', { face: heading })
  project.members.forEach((member) => {
    ensure(88)
    y -= 36
    page.drawLine({
      start: { x: margin, y: y + 15 },
      end: { x: margin + 245, y: y + 15 },
      thickness: 0.5,
      color: ink,
    })
    paragraph(`${member.name}\n${member.student_staff_id}`, { gap: 12 })
  })
  const pages = pdf.getPages()
  pages.forEach((item, index) =>
    item.drawText(
      `DRAFT - Belum ditandatangani | ${index + 1} / ${pages.length}`,
      { x: margin, y: 32, size: 8, font, color: blue },
    ),
  )
  return pdf.save()
}
