import { useState } from 'react'
import { adminRequest } from './api.js'
import useApiResource from '../useApiResource.js'
import {
  EmptyRow,
  FormActions,
  Modal,
  Notice,
  ResourceState,
} from './components.jsx'

const titles = {
  categories: 'Kategori',
  'study-programs': 'Program studi',
  periods: 'Periode akademik',
}

function MasterEditor({ resource, record, onClose, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const body =
      resource === 'periods'
        ? {
            academic_year: form.get('academic_year'),
            semester: Number(form.get('semester')),
          }
        : { name: form.get('name').trim() }
    if (resource === 'categories') body.is_active = form.has('is_active')
    setBusy(true)
    setError(null)
    try {
      await adminRequest(
        `/admin/${resource}${record.id ? '/' + record.id : ''}`,
        { method: record.id ? 'PATCH' : 'POST', body },
      )
      onSaved('Data tersimpan.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={`${record.id ? 'Ubah' : 'Tambah'} ${titles[resource].toLowerCase()}`}
      busy={busy}
      onClose={onClose}
    >
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        {resource === 'periods' ? (
          <>
            <div>
              <label htmlFor="master-year">Tahun akademik</label>
              <input
                id="master-year"
                name="academic_year"
                defaultValue={record.academic_year || ''}
                placeholder="2026/2027"
                pattern="[0-9]{4}/[0-9]{4}"
                required
              />
            </div>
            <div>
              <label htmlFor="master-semester">Semester</label>
              <select
                id="master-semester"
                name="semester"
                defaultValue={record.semester || 1}
              >
                <option value="1">Ganjil</option>
                <option value="2">Genap</option>
              </select>
            </div>
          </>
        ) : (
          <div>
            <label htmlFor="master-name">Nama</label>
            <input
              id="master-name"
              name="name"
              defaultValue={record.name || ''}
              maxLength={resource === 'categories' ? 120 : 150}
              required
            />
          </div>
        )}
        {resource === 'categories' && (
          <label className="admin-checkbox">
            <input
              name="is_active"
              type="checkbox"
              defaultChecked={record.is_active ?? true}
            />
            Kategori aktif
          </label>
        )}
        <FormActions busy={busy} onCancel={onClose} />
      </form>
    </Modal>
  )
}

function DeleteRecord({ resource, record, onClose, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const deactivate = resource === 'categories'
  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    try {
      await adminRequest(`/admin/${resource}/${record.id}`, {
        method: 'DELETE',
      })
      onSaved(deactivate ? 'Kategori dinonaktifkan.' : 'Data dihapus.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={deactivate ? 'Nonaktifkan kategori' : 'Hapus data'}
      busy={busy}
      onClose={onClose}
    >
      <form className="admin-form" onSubmit={submit}>
        <p>
          {record.name || `${record.academic_year} semester ${record.semester}`}
        </p>
        <p className="admin-help">
          {deactivate
            ? 'Kategori ini akan dihapus dari pilihan kategori aktif.'
            : 'Data dapat dihapus setelah relasinya dengan akun atau proyek dilepas.'}
        </p>
        <Notice error={error} />
        <FormActions
          busy={busy}
          onCancel={onClose}
          label={deactivate ? 'Nonaktifkan' : 'Hapus data'}
        />
      </form>
    </Modal>
  )
}

export default function MasterDataPage({ resource }) {
  const result = useApiResource(`/admin/${resource}`)
  const [editor, setEditor] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [message, setMessage] = useState('')
  function saved(text) {
    setEditor(null)
    setRemoving(null)
    setMessage(text)
    result.reload()
  }
  return (
    <section aria-labelledby="master-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="master-title">{titles[resource]}</h2>
          <p>Kelola pilihan yang digunakan pada data capstone.</p>
        </div>
        <button
          className="admin-primary"
          type="button"
          onClick={() => {
            setMessage('')
            setEditor({})
          }}
        >
          Tambah {titles[resource].toLowerCase()}
        </button>
      </div>
      <Notice message={message} />
      <ResourceState resource={result} />
      {result.payload && (
        <div
          className="admin-table-wrap"
          tabIndex={0}
          role="region"
          aria-label={titles[resource]}
        >
          <table className="admin-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>{resource === 'periods' ? 'Tahun akademik' : 'Nama'}</th>
                {resource === 'periods' && <th>Semester</th>}
                {resource === 'categories' && <th>Status</th>}
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {!result.payload.data.length && (
                <EmptyRow columns={resource === 'study-programs' ? 3 : 4} />
              )}
              {result.payload.data.map((record) => (
                <tr key={record.id}>
                  <td className="admin-id">{record.id}</td>
                  <td>
                    <strong>{record.name || record.academic_year}</strong>
                  </td>
                  {resource === 'periods' && (
                    <td>{record.semester === 1 ? 'Ganjil' : 'Genap'}</td>
                  )}
                  {resource === 'categories' && (
                    <td>{record.is_active ? 'Aktif' : 'Nonaktif'}</td>
                  )}
                  <td>
                    <div className="admin-row-actions">
                      <button
                        type="button"
                        onClick={() => {
                          setMessage('')
                          setEditor(record)
                        }}
                        aria-label={`Ubah ${record.name || record.academic_year}`}
                      >
                        Ubah
                      </button>
                      <button
                        type="button"
                        disabled={
                          resource === 'categories' && !record.is_active
                        }
                        onClick={() => {
                          setMessage('')
                          setRemoving(record)
                        }}
                        aria-label={`${resource === 'categories' ? 'Nonaktifkan' : 'Hapus'} ${record.name || record.academic_year}`}
                      >
                        {resource === 'categories' ? 'Nonaktifkan' : 'Hapus'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editor && (
        <MasterEditor
          resource={resource}
          record={editor}
          onClose={() => setEditor(null)}
          onSaved={saved}
        />
      )}
      {removing && (
        <DeleteRecord
          resource={resource}
          record={removing}
          onClose={() => setRemoving(null)}
          onSaved={saved}
        />
      )}
    </section>
  )
}
