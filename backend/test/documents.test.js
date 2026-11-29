import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createPool } from '../src/db.js'
import { migrate } from '../scripts/migrate.js'
import { seed } from '../scripts/seed.js'
import { saveStagePdfUpload } from '../src/documents.js'

const connection =
  process.env.TEST_DATABASE_URL ||
  'postgres://capstone:capstone@localhost:5432/capstone'
const schema = `test_documents_${process.pid}_${Date.now()}`
const setup = createPool(connection)
const pool = createPool(connection, { options: `-c search_path=${schema}` })
let samples,
  uploadDir,
  sequence = 0

before(async () => {
  await setup.query(`CREATE SCHEMA ${schema}`)
  await migrate(pool)
  samples = await seed(pool)
  uploadDir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'capstone-documents-test-'),
  )
})
after(async () => {
  await pool.end()
  await setup.query(`DROP SCHEMA ${schema} CASCADE`)
  await setup.end()
  if (uploadDir) {
    assert.equal(
      path.dirname(path.resolve(uploadDir)),
      path.resolve(os.tmpdir()),
    )
    assert.ok(path.basename(uploadDir).startsWith('capstone-documents-test-'))
    await fs.rm(uploadDir, { recursive: true, force: true })
  }
})

async function upload(body = {}) {
  const filePath = path.join(uploadDir, `${++sequence}.pdf`)
  await fs.writeFile(
    filePath,
    '%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n',
  )
  return saveStagePdfUpload(pool, uploadDir, {
    projectId: String(samples.projects.draft),
    stageNo: 1,
    actor: { id: String(samples.users['DUMMY-STUDENT-7']), role: 'student' },
    file: { path: filePath, originalname: 'proposal.pdf' },
    body,
  })
}

test('replacement counts all remaining active files and rolls back the archive when storage is exceeded', async () => {
  const first = await upload()
  await upload()
  await upload()
  const total = (
    await pool.query(
      "SELECT SUM(size_bytes) AS bytes FROM documents WHERE status = 'active'",
    )
  ).rows[0].bytes
  await pool.query(
    `UPDATE system_settings SET value = value || $1::jsonb WHERE id = 1`,
    [
      JSON.stringify({
        total_project_mb: (Number(total) - 1) / 1024 / 1024,
        document_limits: { form_1: { max_mb: 1, extensions: ['pdf'] } },
      }),
    ],
  )
  await assert.rejects(upload({ replace_document_id: String(first.id) }), {
    code: 'PROJECT_SIZE_LIMIT_EXCEEDED',
  })
  assert.equal(
    (await pool.query('SELECT status FROM documents WHERE id = $1', [first.id]))
      .rows[0].status,
    'active',
  )
  assert.equal((await fs.readdir(uploadDir)).length, 3)
})
