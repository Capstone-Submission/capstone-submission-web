import { PDFDocument, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import regularUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf?url'
import boldUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf?url'
import { formatWibDate } from '../admin/wib.js'

async function asset(url) {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error('The peer review report asset could not be loaded.')
  }
  return response.arrayBuffer()
}

export async function createPeerReviewPdf({ project, peerReview }) {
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

  pdf.setTitle(`Peer Review Report - ${project.team_name || project.title}`)
  pdf.setAuthor('President University - Capstone Submission')

  const ink = rgb(0.157, 0.157, 0.157)
  const muted = rgb(0.32, 0.36, 0.42)
  const blue = rgb(0.231, 0.349, 0.596)
  const lineColor = rgb(0.84, 0.86, 0.9)
  const margin = 52
  const bodyWidth = 491

  let page
  let y

  function newPage() {
    page = pdf.addPage([595.28, 841.89])
    y = 782
  }

  function ensure(height) {
    if (y - height < 64) newPage()
  }

  function writeLines(
    text,
    {
      size = 10,
      face = font,
      color = ink,
      gap = 6,
      indent = 0,
      width = bodyWidth,
    } = {},
  ) {
    const lines = []
    for (const block of String(text ?? '').split('\n')) {
      let line = ''
      for (const word of block.split(/\s+/)) {
        if (!word) continue
        if (face.widthOfTextAtSize(word, size) > width - indent) {
          if (line) lines.push(line)
          let fragment = ''
          for (const char of word) {
            if (face.widthOfTextAtSize(fragment + char, size) > width - indent) {
              lines.push(fragment)
              fragment = ''
            }
            fragment += char
          }
          line = fragment
        } else if (
          line &&
          face.widthOfTextAtSize(`${line} ${word}`, size) > width - indent
        ) {
          lines.push(line)
          line = word
        } else {
          line = line ? `${line} ${word}` : word
        }
      }
      lines.push(line)
    }

    for (const line of lines) {
      ensure(size * 1.5)
      if (line) {
        page.drawText(line, {
          x: margin + indent,
          y,
          size,
          font: face,
          color,
        })
      }
      y -= size * 1.5
    }
    y -= gap
  }

  function divider() {
    ensure(12)
    page.drawLine({
      start: { x: margin, y: y + 4 },
      end: { x: margin + bodyWidth, y: y + 4 },
      thickness: 0.6,
      color: lineColor,
    })
    y -= 10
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
  page.drawText('Faculty of Artificial Intelligence and Smart Manufacturing', {
    x: 128,
    y: 749,
    size: 10,
    font,
    color: ink,
  })
  page.drawText(`Generated: ${formatWibDate(new Date().toISOString())}`, {
    x: 128,
    y: 734,
    size: 9,
    font,
    color: muted,
  })
  page.drawLine({
    start: { x: margin, y: 717 },
    end: { x: 543, y: 717 },
    thickness: 1.3,
    color: blue,
  })
  y = 690

  writeLines('GROUP PEER REVIEW REPORT', {
    face: heading,
    size: 14,
    color: blue,
    gap: 8,
  })
  writeLines(`Project: ${project.title}`, { face: heading, size: 11, gap: 2 })
  writeLines(`Team: ${project.team_name || '-'}`, { gap: 2 })
  writeLines(`Advisor: ${project.advisor?.name || 'Not assigned'}`, { gap: 2 })
  writeLines(`Academic year: ${project.period?.academic_year || '-'}`, {
    gap: 10,
  })

  if (!peerReview?.questionnaire) {
    writeLines('No active peer review questionnaire is configured.', {
      color: muted,
    })
  } else {
    const questionnaire = peerReview.questionnaire
    const criteria = questionnaire.criteria || []

    writeLines(`Questionnaire: ${questionnaire.title}`, {
      face: heading,
      size: 11,
      gap: 4,
    })
    if (questionnaire.description) {
      writeLines(questionnaire.description, { color: muted, gap: 10 })
    }

    divider()
    writeLines('1. Member Summary', {
      face: heading,
      size: 12,
      color: blue,
      gap: 8,
    })

    for (const member of peerReview.summary || []) {
      const role = member.is_leader ? 'Leader' : 'Member'
      const avg =
        member.overall_average != null
          ? ` | Overall avg: ${member.overall_average}`
          : ''
      writeLines(
        `${member.name} (${member.student_staff_id}) - ${role} | Reviews received: ${member.response_count}${avg}`,
        { face: heading, size: 10, gap: 3 },
      )

      for (const criterion of criteria) {
        if (criterion.type === 'yes_no') {
          const counts = member.yes_no_counts?.[criterion.key] || {
            yes: 0,
            no: 0,
          }
          writeLines(
            `- ${criterion.label}: Yes (${counts.yes}), No (${counts.no})`,
            { size: 9, color: muted, indent: 10, gap: 2 },
          )
        } else if (criterion.type !== 'essay') {
          const score = member.criteria_averages?.[criterion.key]
          writeLines(
            `- ${criterion.label}: ${score != null ? score : 'Not rated'}`,
            { size: 9, color: muted, indent: 10, gap: 2 },
          )
        }
      }
      y -= 4
    }

    if (Array.isArray(peerReview.responses)) {
      divider()
      writeLines(
        `2. Detailed Peer Review Responses (${peerReview.responses.length})`,
        { face: heading, size: 12, color: blue, gap: 8 },
      )

      if (!peerReview.responses.length) {
        writeLines('No peer review responses submitted yet.', { color: muted })
      }

      for (const resp of peerReview.responses) {
        writeLines(
          `Form ${resp.stage_no} | ${resp.reviewer_name} -> ${resp.reviewed_user_name} (${formatWibDate(resp.updated_at || resp.created_at)})`,
          { face: heading, size: 10, gap: 3 },
        )

        for (const criterion of criteria) {
          if (criterion.type === 'yes_no') {
            const ans = resp.answers?.[criterion.key]
            const reason = resp.answers?.[`${criterion.key}_reason`]
            writeLines(
              `- ${criterion.label}: ${ans === 'yes' ? 'Yes' : ans === 'no' ? 'No' : '-'}`,
              { size: 9, indent: 10, gap: reason ? 1 : 3 },
            )
            if (reason) {
              writeLines(`Reason: ${reason}`, {
                size: 9,
                color: muted,
                indent: 18,
                gap: 3,
              })
            }
          } else if (criterion.type === 'essay') {
            const text = resp.answers?.[criterion.key]
            writeLines(`- ${criterion.label}: ${text || '-'}`, {
              size: 9,
              indent: 10,
              gap: 3,
            })
          } else {
            const score = resp.scores?.[criterion.key]
            writeLines(`- ${criterion.label}: ${score ?? '-'}`, {
              size: 9,
              indent: 10,
              gap: 3,
            })
          }
        }

        if (resp.comments) {
          writeLines(`Comments: ${resp.comments}`, {
            size: 9,
            color: muted,
            indent: 10,
            gap: 2,
          })
        }
        if (resp.attachment) {
          writeLines(`Attachment: ${resp.attachment.original_name}`, {
            size: 9,
            color: blue,
            indent: 10,
            gap: 2,
          })
        }
        y -= 6
      }
    }
  }

  const pages = pdf.getPages()
  pages.forEach((item, index) =>
    item.drawText(`Peer Review Report | Page ${index + 1} / ${pages.length}`, {
      x: margin,
      y: 32,
      size: 8,
      font,
      color: blue,
    }),
  )

  return pdf.save()
}
