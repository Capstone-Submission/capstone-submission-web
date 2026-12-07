import { pathToFileURL } from 'node:url'
import bcrypt from 'bcryptjs'
import { createPool, transaction } from '../src/db.js'
import { configFromEnv } from '../src/config.js'
import { passwordSchema, parse } from '../src/validation.js'
import { defaultRequiredDocuments } from '../src/document-checklist.js'
import {
  DEFAULT_FORM_DESCRIPTIONS,
  defaultFormFields,
} from '../src/form-fields.js'

const projectSamples = [
  {
    key: 'solar',
    title: 'Stasiun Pengisian Daya Surya',
    team: 'Arunika',
    categories: ['IoT'],
    program: 'Informatika',
    image: 'arunika',
    overview:
      'Panel surya mengisi baterai untuk memasok daya ke port USB. Pengendali mengirim data tegangan ke dasbor melalui jaringan. Stasiun ini dirancang untuk ruang terbuka.',
  },
  {
    key: 'hydro',
    title: 'Pemantauan Hidroponik',
    team: 'Akar Lab',
    categories: ['IoT'],
    program: 'Informatika',
    image: 'tanam',
    overview:
      'Sensor mengukur pH dan suhu larutan nutrisi. Pengelola kebun memantau perubahan dari dasbor. Sistem memberi peringatan saat larutan perlu diperiksa.',
  },
  {
    key: 'pulse',
    title: 'Monitor Denyut Nadi Portabel',
    team: 'Nadi Lab',
    categories: ['Health Care'],
    program: 'Informatika',
    image: 'nadi',
    overview:
      'Sensor optik membaca denyut nadi melalui jari. Layar menampilkan grafik dan jumlah denyut per menit. Prototipe ini digunakan untuk praktikum sensor biomedis.',
  },
  {
    key: 'sorter',
    title: 'Penyortir Barang Otomatis',
    team: 'Lini Mekanik',
    categories: ['AI'],
    program: 'Informatika',
    image: 'sortir',
    overview:
      'Kamera memotret barang di konveyor. Model visi komputer mengelompokkan barang berdasarkan bentuk. Lengan pengarah memindahkan barang ke wadah yang sesuai.',
  },
  {
    key: 'transit',
    title: 'Peta Transit Aksesibel',
    team: 'Lintas Kota',
    categories: ['AI'],
    program: 'Sistem Informasi',
    image: 'rute',
    overview:
      'Peta menandai halte dengan fasilitas aksesibilitas. Model rekomendasi menyarankan rute sesuai kebutuhan pengguna. Pengguna dapat melaporkan perubahan fasilitas.',
  },
  {
    key: 'air',
    title: 'Sensor Kualitas Udara Ruang',
    team: 'Ruang Bernapas',
    categories: ['IoT', 'Health Care'],
    program: 'Sistem Informasi',
    image: 'ruang',
    overview:
      'Sensor mencatat konsentrasi karbon dioksida di ruang belajar. Dasbor menampilkan grafik pengukuran. Catatan membantu pengelola menentukan kapan perlu membuka ventilasi.',
  },
  {
    key: 'draft',
    title: 'Analisis Keamanan Jaringan Kampus',
    team: 'Demo Security',
    categories: ['Cyber Security'],
    program: 'Informatika',
    published: false,
    status: 'draft',
    overview:
      'Contoh proyek draft untuk memeriksa bahwa katalog publik tidak menampilkan proyek yang belum terbit.',
  },
  {
    key: 'review',
    title: 'Asisten Penjadwalan Ruang',
    team: 'Demo Review',
    categories: ['AI'],
    program: 'Sistem Informasi',
    published: false,
    status: 'submitted',
    overview:
      'Contoh proyek yang sudah diajukan dan menunggu review untuk memeriksa pembatasan katalog publik.',
  },
]

export async function seed(pool, password = 'CapstoneDemo123!') {
  const hash = await bcrypt.hash(parse(passwordSchema, password), 12)
  return transaction(pool, async (client) => {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('capstone.development.seed'))",
    )
    const categoryIds = {}
    for (const name of ['AI', 'Cyber Security', 'IoT', 'Health Care']) {
      await client.query(
        'INSERT INTO categories (name) VALUES ($1) ON CONFLICT DO NOTHING',
        [name],
      )
      categoryIds[name] = (
        await client.query(
          'SELECT id FROM categories WHERE LOWER(name) = LOWER($1)',
          [name],
        )
      ).rows[0].id
    }
    const programs = {}
    for (const name of ['Informatika', 'Sistem Informasi']) {
      await client.query(
        'INSERT INTO study_programs (name) VALUES ($1) ON CONFLICT DO NOTHING',
        [name],
      )
      programs[name] = (
        await client.query(
          'SELECT id FROM study_programs WHERE LOWER(name) = LOWER($1)',
          [name],
        )
      ).rows[0].id
    }
    const periods = []
    for (const year of ['2025/2026', '2026/2027']) {
      await client.query(
        'INSERT INTO periods (academic_year) VALUES ($1) ON CONFLICT DO NOTHING',
        [year],
      )
      periods.push(
        (
          await client.query(
            'SELECT id FROM periods WHERE academic_year = $1',
            [year],
          )
        ).rows[0].id,
      )
    }

    const users = {}
    const accounts = [
      {
        identifier: 'DUMMY-ADMIN',
        name: 'Demo Super Admin',
        role: 'super_admin',
      },
      { identifier: 'DUMMY-STAFF-1', name: 'Demo Advisor Satu', role: 'staff' },
      { identifier: 'DUMMY-STAFF-2', name: 'Demo Advisor Dua', role: 'staff' },
      ...Array.from({ length: 11 }, (_, i) => ({
        identifier: `DUMMY-STUDENT-${i + 1}`,
        name:
          i === 10 ? 'Demo Peer Review Student' : `Demo Mahasiswa ${i + 1}`,
        role: 'student',
        program:
          projectSamples[i]?.program ||
          (i === 10 ? 'Sistem Informasi' : 'Informatika'),
      })),
    ]
    for (const account of accounts) {
      await client.query(
        `INSERT INTO users (student_staff_id, name, role, study_program_id, email, password_hash)
        VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (student_staff_id) DO NOTHING`,
        [
          account.identifier,
          account.name,
          account.role,
          programs[account.program],
          `${account.identifier.toLowerCase()}@example.invalid`,
          hash,
        ],
      )
      const { rows } = await client.query(
        'SELECT id, role FROM users WHERE student_staff_id = $1',
        [account.identifier],
      )
      if (rows[0].role !== account.role)
        throw new Error(
          `Seed account ${account.identifier} has a different role. No changes were committed.`,
        )
      users[account.identifier] = rows[0].id
    }

    const stageDefaults = [
      { no: 1, name: 'Form 1 — Proposal', offsetDays: 14 },
      { no: 2, name: 'Form 2 — Progress & SRS', offsetDays: -3 },
      { no: 3, name: 'Form 3 — Implementation', offsetDays: 21 },
      { no: 4, name: 'Form 4 — Testing & Video', offsetDays: 28 },
      { no: 5, name: 'Form 5 — Final Documents', offsetDays: 35 },
    ]
    const stages = []
    for (const stage of stageDefaults) {
      let result = await client.query(
        'SELECT id FROM form_stages WHERE stage_no = $1 ORDER BY id LIMIT 1',
        [stage.no],
      )
      const deadline = new Date(Date.now() + stage.offsetDays * 86400000)
      if (!result.rows[0]) {
        result = await client.query(
          'INSERT INTO form_stages (stage_no, name, default_deadline, is_active) VALUES ($1, $2, $3, TRUE) RETURNING id',
          [stage.no, stage.name, deadline],
        )
      } else {
        await client.query(
          `UPDATE form_stages
          SET default_deadline = COALESCE(default_deadline, $1),
              name = CASE WHEN name = $2 THEN $3 ELSE name END
          WHERE id = $4`,
          [deadline, `Form ${stage.no}`, stage.name, result.rows[0].id],
        )
      }
      stages.push(result.rows[0].id)
    }

    const periodOffsets = [
      [30, 45, 60, 75, 90],
      [120, 135, 150, 165, 180],
    ]
    for (const [periodIndex, periodId] of periods.entries()) {
      const offsets = periodOffsets[periodIndex] || periodOffsets[0]
      for (const [stageIndex, stageId] of stages.entries()) {
        const stageDef = stageDefaults[stageIndex]
        const deadline = new Date(Date.now() + offsets[stageIndex] * 86400000)
        const hardDeadline = new Date(deadline.getTime() + 7 * 86400000)
        const requiredDocs = defaultRequiredDocuments(stageDef.no)
        await client.query(
          `INSERT INTO period_form_deadlines (
            period_id, stage_id, name, description, form_fields, deadline, hard_deadline, is_active, late_penalty_percent, required_documents
          ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, TRUE, 5, $8::jsonb)
          ON CONFLICT (period_id, stage_id) DO NOTHING`,
          [
            periodId,
            stageId,
            stageDef.name,
            DEFAULT_FORM_DESCRIPTIONS[stageDef.no] || '',
            JSON.stringify(defaultFormFields(stageDef.no)),
            deadline,
            hardDeadline,
            JSON.stringify(requiredDocs),
          ],
        )
      }
    }

    const projects = {}
    for (const [index, sample] of projectSamples.entries()) {
      const title = `[DEMO] ${sample.title}`
      let result = await client.query(
        'SELECT id FROM projects WHERE title = $1 AND team_name = $2 ORDER BY id LIMIT 1',
        [title, sample.team],
      )
      if (!result.rows[0]) {
        result = await client.query(
          `INSERT INTO projects (title, overview, team_name, advisor_id, period_id, status, is_published, thumbnail_url)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [
            title,
            sample.overview,
            sample.team,
            users['DUMMY-STAFF-1'],
            periods[index % periods.length],
            sample.status || 'published',
            sample.published !== false,
            sample.image ? `/project-images/${sample.image}.webp` : null,
          ],
        )
        const projectId = result.rows[0].id
        await client.query(
          'INSERT INTO project_members (project_id, user_id, study_program_id, is_leader) VALUES ($1, $2, $3, TRUE)',
          [
            projectId,
            users[`DUMMY-STUDENT-${index + 1}`],
            programs[sample.program],
          ],
        )
        // The air project deliberately has members from two programs for filter QA.
        if (sample.key === 'air') {
          await client.query(
            'INSERT INTO project_members (project_id, user_id, study_program_id) VALUES ($1, $2, $3)',
            [projectId, users['DUMMY-STUDENT-10'], programs.Informatika],
          )
        }
        for (const name of sample.categories) {
          await client.query(
            'INSERT INTO project_categories (project_id, category_id) VALUES ($1, $2)',
            [projectId, categoryIds[name]],
          )
        }
        for (const stageId of stages) {
          await client.query(
            `INSERT INTO stage_submissions (project_id, stage_id, status, data)
            VALUES ($1, $2, $3, $4)`,
            [
              projectId,
              stageId,
              sample.published === false ? 'draft' : 'approved',
              JSON.stringify({ overview: sample.overview }),
            ],
          )
        }
      }
      projects[sample.key] = result.rows[0].id
    }
    await client.query(
      `INSERT INTO project_members (project_id, user_id, study_program_id)
      SELECT $1, $2, $3
      WHERE NOT EXISTS (
        SELECT 1 FROM project_members
        WHERE project_id = $1 AND user_id = $2 AND removed_at IS NULL
      )`,
      [
        projects.review,
        users['DUMMY-STUDENT-11'],
        programs['Sistem Informasi'],
      ],
    )
    for (const [body, hidden] of [
      ['Komentar demo untuk mencoba moderasi proyek.', false],
      ['Komentar demo tersembunyi untuk pengujian visibilitas.', true],
    ]) {
      await client.query(
        `INSERT INTO comments (project_id, user_id, body, is_hidden)
        SELECT $1, $2, $3, $4 WHERE NOT EXISTS (
          SELECT 1 FROM comments WHERE project_id = $1 AND user_id = $2 AND body = $3
        )`,
        [projects.solar, users['DUMMY-STUDENT-1'], body, hidden],
      )
    }

    const dummyCriteria = [
      {
        key: 'communication',
        label:
          'Do all of your capstone project members communicate actively and effectively in various capstone project professional contexts?',
        type: 'yes_no',
        yes_label: 'Yes',
        no_label:
          'No, the following student did not communicate actively and effectively in various professional contexts.',
        required: true,
      },
      {
        key: 'professional_responsibility',
        label:
          'Do all of your capstone project members fulfil their duties in realizing the capstone project professionally, and responsibly, following legal and ethical principles?',
        type: 'yes_no',
        yes_label: 'Yes',
        no_label:
          'No, the following student did not fulfil their duties in realizing the capstone project professionally, and responsibly, following legal and ethical principles.',
        required: true,
      },
      {
        key: 'role_effectiveness',
        label:
          'Do the capstone leader and/or capstone project members conduct capstone project activities effectively and efficiently according to their role?',
        type: 'yes_no',
        yes_label: 'Yes',
        no_label:
          'No, the following student did not fulfil their duties in conducting capstone project activities effectively and efficiently according to their role.',
        required: true,
      },
    ]
    await client.query(
      `INSERT INTO peer_review_questionnaires (title, description, criteria, is_active, created_by)
      SELECT $1, $2, $3::jsonb, TRUE, $4
      WHERE NOT EXISTS (SELECT 1 FROM peer_review_questionnaires)`,
      [
        'Capstone Peer Review',
        'Required peer review to be completed by every group member before proceeding to the next form.',
        JSON.stringify(dummyCriteria),
        users['DUMMY-ADMIN'],
      ],
    )

    return { users, projects, categories: categoryIds, programs, periods }
  })
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (process.env.NODE_ENV === 'production')
    throw new Error('The dummy seed is for development only.')
  const pool = createPool(configFromEnv().databaseUrl)
  try {
    const result = await seed(
      pool,
      process.env.DUMMY_PASSWORD || 'CapstoneDemo123!',
    )
    console.log(
      'Dummy accounts and projects are ready. Existing seed accounts keep their current passwords.',
    )
    console.log(JSON.stringify(result, null, 2))
  } finally {
    await pool.end()
  }
}
