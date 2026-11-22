import { useState } from 'react'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import { adminRequest, queryString, roleNames } from './api.js'
import useApiResource from '../useApiResource.js'
import {
  EmptyRow,
  FormActions,
  Modal,
  Notice,
  Pagination,
  ResourceState,
} from './components.jsx'

function UserEditor({ user, programs, onClose, onSaved }) {
  const [role, setRole] = useState(user?.role || 'student')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const body = {
      name: form.get('name').trim(),
      role,
      study_program_id: form.get('study_program_id') || null,
      email: form.get('email').trim() || null,
    }
    if (user) body.is_active = form.has('is_active')
    else
      Object.assign(body, {
        student_staff_id: form.get('identifier').trim(),
        password: form.get('password'),
      })
    setBusy(true)
    setError(null)
    try {
      const result = await adminRequest(
        user ? `/admin/users/${user.id}` : '/admin/users',
        {
          method: user ? 'PATCH' : 'POST',
          body,
        },
      )
      onSaved('Data pengguna tersimpan.', result.data)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={user ? 'Ubah pengguna' : 'Tambah pengguna'}
      busy={busy}
      onClose={onClose}
    >
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="user-id">Student / staff ID</label>
          <input
            id="user-id"
            name="identifier"
            defaultValue={user?.student_staff_id}
            required
            maxLength={50}
            readOnly={Boolean(user)}
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor="user-name">Nama lengkap</label>
          <input
            id="user-name"
            name="name"
            defaultValue={user?.name}
            required
            maxLength={150}
          />
        </div>
        <div className="admin-form-grid">
          <div>
            <label htmlFor="user-role">Role</label>
            <select
              id="user-role"
              value={role}
              onChange={(event) => setRole(event.target.value)}
            >
              {Object.entries(roleNames).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="user-program">Program studi</label>
            <select
              id="user-program"
              name="study_program_id"
              defaultValue={user?.study_program_id || ''}
              required={role === 'student'}
            >
              <option value="">Pilih program studi</option>
              {programs.map((program) => (
                <option key={program.id} value={program.id}>
                  {program.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="user-email">Email kampus (opsional)</label>
          <input
            id="user-email"
            type="email"
            name="email"
            defaultValue={user?.email || ''}
            maxLength={254}
          />
        </div>
        {user ? (
          <label className="admin-checkbox">
            <input
              name="is_active"
              type="checkbox"
              defaultChecked={user.is_active}
            />
            Akun aktif
          </label>
        ) : (
          <div>
            <label htmlFor="user-password">Password awal</label>
            <input
              id="user-password"
              type="password"
              name="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={72}
            />
            <p className="admin-help">Minimal 8 karakter.</p>
          </div>
        )}
        <FormActions
          busy={busy}
          onCancel={onClose}
          label={user ? 'Simpan perubahan' : 'Buat akun'}
        />
      </form>
    </Modal>
  )
}

function PasswordReset({ user, onClose, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (form.get('password') !== form.get('confirmation')) {
      setError(new Error('Konfirmasi password harus sama.'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      await adminRequest(`/admin/users/${user.id}/reset-password`, {
        method: 'POST',
        body: { new_password: form.get('password') },
      })
      onSaved(`Password ${user.name} berhasil direset.`)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Reset password" busy={busy} onClose={onClose}>
      <p className="admin-help">
        {user.name} — {user.student_staff_id}
      </p>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="reset-password">Password baru</label>
          <input
            id="reset-password"
            name="password"
            type="password"
            required
            minLength={8}
            maxLength={72}
            autoComplete="new-password"
          />
        </div>
        <div>
          <label htmlFor="reset-confirmation">Konfirmasi password</label>
          <input
            id="reset-confirmation"
            name="confirmation"
            type="password"
            required
            minLength={8}
            maxLength={72}
            autoComplete="new-password"
          />
        </div>
        <FormActions busy={busy} onCancel={onClose} label="Reset password" />
      </form>
    </Modal>
  )
}

export default function UsersPage() {
  const currentUser = useOutletContext()
  const navigate = useNavigate()
  const [filters, setFilters] = useState({
    page: 1,
    keyword: '',
    role: '',
    is_active: '',
  })
  const users = useApiResource(`/admin/users?${queryString(filters)}`)
  const programs = useApiResource('/admin/study-programs')
  const [editor, setEditor] = useState(null)
  const [passwordUser, setPasswordUser] = useState(null)
  const [message, setMessage] = useState('')

  function saved(text, changedUser) {
    if (changedUser?.id === currentUser.id) {
      localStorage.setItem('auth_user', JSON.stringify(changedUser))
      if (!changedUser.is_active) {
        localStorage.removeItem('auth_user')
        localStorage.removeItem('auth_token')
        navigate('/login', { replace: true })
        return
      }
      if (changedUser.role !== 'super_admin') {
        navigate('/', { replace: true })
        return
      }
    }
    setEditor(null)
    setPasswordUser(null)
    setMessage(text)
    users.reload()
  }
  function search(event) {
    event.preventDefault()
    setMessage('')
    setFilters({
      page: 1,
      ...Object.fromEntries(new FormData(event.currentTarget)),
    })
  }

  return (
    <section aria-labelledby="admin-users-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="admin-users-title">Pengguna</h2>
          <p>Kelola akun, role, dan akses pengguna.</p>
        </div>
        <div className="admin-actions">
          <Link className="admin-button" to="/admin/users/import">
            Impor mahasiswa
          </Link>
          <button
            className="admin-primary"
            type="button"
            onClick={() => {
              setMessage('')
              setEditor({})
            }}
            disabled={!programs.payload}
          >
            Tambah pengguna
          </button>
        </div>
      </div>
      <form className="admin-filters" onSubmit={search}>
        <div className="admin-search">
          <label htmlFor="users-keyword">Nama atau ID</label>
          <input
            id="users-keyword"
            name="keyword"
            type="search"
            placeholder="Cari pengguna"
          />
        </div>
        <div>
          <label htmlFor="users-role">Role</label>
          <select id="users-role" name="role">
            <option value="">Semua role</option>
            {Object.entries(roleNames).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="users-active">Status akun</label>
          <select id="users-active" name="is_active">
            <option value="">Semua status</option>
            <option value="true">Aktif</option>
            <option value="false">Nonaktif</option>
          </select>
        </div>
        <button type="submit">Cari</button>
      </form>
      <Notice message={message} />
      <ResourceState resource={users} />
      <Notice error={programs.error} retry={programs.reload} />
      {users.payload && (
        <>
          <div
            className="admin-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Tabel pengguna"
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Pengguna</th>
                  <th>Role</th>
                  <th>Program studi</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {!users.payload.data.length && <EmptyRow columns={5} />}
                {users.payload.data.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <strong>{user.name}</strong>
                      <span className="admin-cell-secondary">
                        {user.student_staff_id}
                      </span>
                    </td>
                    <td>{roleNames[user.role] || user.role}</td>
                    <td>
                      {programs.payload?.data.find(
                        (program) => program.id === user.study_program_id,
                      )?.name || '—'}
                    </td>
                    <td>
                      <span
                        className={`admin-status-label ${user.is_active ? 'is-active' : ''}`}
                      >
                        {user.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td>
                      <div className="admin-row-actions">
                        <button
                          type="button"
                          aria-label={`Ubah ${user.name}`}
                          onClick={() => {
                            setMessage('')
                            setEditor(user)
                          }}
                          disabled={!programs.payload}
                        >
                          Ubah
                        </button>
                        <button
                          type="button"
                          aria-label={`Reset password ${user.name}`}
                          onClick={() => {
                            setMessage('')
                            setPasswordUser(user)
                          }}
                        >
                          Reset password
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="admin-help">
            {users.payload.pagination.total} pengguna
          </p>
          <Pagination
            pagination={users.payload.pagination}
            onPage={(page) => setFilters((previous) => ({ ...previous, page }))}
          />
        </>
      )}
      {editor && (
        <UserEditor
          user={editor.id ? editor : null}
          programs={programs.payload?.data || []}
          onClose={() => setEditor(null)}
          onSaved={saved}
        />
      )}
      {passwordUser && (
        <PasswordReset
          user={passwordUser}
          onClose={() => setPasswordUser(null)}
          onSaved={saved}
        />
      )}
    </section>
  )
}
