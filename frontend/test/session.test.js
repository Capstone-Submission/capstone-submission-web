import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const originalFetch = globalThis.fetch
const originalChannel = globalThis.BroadcastChannel
const writes = []
globalThis.localStorage = {
  removeItem() {},
  setItem(...args) {
    writes.push(args)
  },
}
globalThis.BroadcastChannel = class {
  postMessage() {}
}
const session = await import('../src/session.js')
const { apiRequest, apiBlob } = await import('../src/api.js')
const user = { id: '1', name: 'Student', role: 'student' }
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
const validSession = (token = 'access-1') =>
  json({ accessToken: token, user, refreshToken: 'never-persist-this' })
after(() => {
  globalThis.fetch = originalFetch
  globalThis.BroadcastChannel = originalChannel
  delete globalThis.localStorage
})

test('session restoration, expiry, binary requests and logout keep tokens out of persistent storage', async (t) => {
  await t.test('reload restoration shares one refresh request', async () => {
    let calls = 0
    globalThis.fetch = async (url, options) => {
      calls++
      assert.ok(url.endsWith('/auth/refresh'))
      assert.equal(options.credentials, 'include')
      return validSession()
    }
    const [a, b] = await Promise.all([
      session.restoreSession(),
      session.restoreSession(),
    ])
    assert.equal(calls, 1)
    assert.equal(a, b)
    assert.equal(session.getSession().user.id, '1')
  })
  await t.test(
    'concurrent 401s refresh once and retry with the new access token',
    async () => {
      let refreshes = 0
      globalThis.fetch = async (url, options) => {
        if (url.endsWith('/auth/refresh')) {
          refreshes++
          return validSession('access-2')
        }
        return options.headers.Authorization === 'Bearer access-2'
          ? json({ data: [] })
          : json({ message: 'Expired' }, 401)
      }
      await Promise.all([
        apiRequest('/student/project'),
        apiRequest('/student/project/stages'),
      ])
      assert.equal(refreshes, 1)
    },
  )
  await t.test(
    'multipart upload leaves boundary generation to the browser and binary response stays a Blob',
    async () => {
      const form = new FormData()
      form.append(
        'file',
        new Blob(['%PDF-test'], { type: 'application/pdf' }),
        'test.pdf',
      )
      globalThis.fetch = async (_url, options) => {
        assert.equal(options.body, form)
        assert.equal(options.headers['Content-Type'], undefined)
        return json({ data: { id: '2' } })
      }
      await apiRequest('/student/stages/1/documents', {
        method: 'POST',
        body: form,
      })
      globalThis.fetch = async () =>
        new Response('%PDF-test', {
          headers: { 'Content-Type': 'application/pdf' },
        })
      const blob = await apiBlob('/documents/2/file')
      assert.equal(await blob.text(), '%PDF-test')
    },
  )
  await t.test(
    'a delayed refresh cannot restore a locally cleared session',
    async () => {
      let resolve
      globalThis.fetch = () =>
        new Promise((done) => {
          resolve = done
        })
      const pending = session.restoreSession({ force: true })
      session.clearSession()
      resolve(validSession('stale'))
      await pending
      assert.equal(session.getAccessToken(), null)
      assert.equal(session.getSession().user, null)
    },
  )
  await t.test(
    'network errors allow retry and revoked cookies redirect to login state',
    async () => {
      globalThis.fetch = async () => validSession()
      await session.login('STU-1', 'sample-password')
      globalThis.fetch = async () => {
        throw new TypeError('Offline')
      }
      assert.equal(await session.restoreSession({ force: true }), null)
      assert.equal(session.getSession().status, 'error')
      globalThis.fetch = async () => json({ message: 'Expired session' }, 401)
      await session.restoreSession({ force: true })
      assert.equal(session.getSession().status, 'anonymous')
    },
  )
  await t.test('logout clears the in-memory identity and tokens', async () => {
    globalThis.fetch = async (url) =>
      url.endsWith('/auth/logout')
        ? new Response(null, { status: 204 })
        : validSession()
    await session.login('STU-1', 'sample-password')
    await session.logout()
    assert.equal(session.getSession().status, 'anonymous')
    assert.equal(session.getAccessToken(), null)
    assert.deepEqual(writes, [])
  })
})
