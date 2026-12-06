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
  categories: 'Categories',
  'study-programs': 'Study programs',
  periods: 'Academic periods',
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
      onSaved('Record saved.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={`${record.id ? 'Edit' : 'Add'} ${titles[resource].toLowerCase()}`}
      busy={busy}
      onClose={onClose}
    >
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        {resource === 'periods' ? (
          <>
            <div>
              <label htmlFor="master-year">Academic year</label>
              <input
                id="master-year"
                name="academic_year"
                defaultValue={record.academic_year || ''}
                placeholder="2026/2027"
                pattern="[0-9]{4}/[0-9]{4}"
                required
              />
            </div>
          </>
        ) : (
          <div>
            <label htmlFor="master-name">Name</label>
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
            Active category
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
      onSaved(deactivate ? 'Category deactivated.' : 'Record deleted.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={deactivate ? 'Deactivate category' : 'Delete record'}
      busy={busy}
      onClose={onClose}
    >
      <form className="admin-form" onSubmit={submit}>
        <p>
          {record.name || record.academic_year}
        </p>
        <p className="admin-help">
          {deactivate
            ? 'This category will be removed from the active category options.'
            : 'This record can be deleted after it is no longer linked to an account or project.'}
        </p>
        <Notice error={error} />
        <FormActions
          busy={busy}
          onCancel={onClose}
          label={deactivate ? 'Deactivate' : 'Delete record'}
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
          <p>Manage options used in capstone records.</p>
        </div>
        <button
          className="admin-primary"
          type="button"
          onClick={() => {
            setMessage('')
            setEditor({})
          }}
        >
          Add {titles[resource].toLowerCase()}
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
                <th>{resource === 'periods' ? 'Academic year' : 'Name'}</th>
                {resource === 'categories' && <th>Status</th>}
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {!result.payload.data.length && (
                <EmptyRow columns={resource === 'categories' ? 4 : 3} />
              )}
              {result.payload.data.map((record) => (
                <tr key={record.id}>
                  <td className="admin-id">{record.id}</td>
                  <td>
                    <strong>{record.name || record.academic_year}</strong>
                  </td>
                  {resource === 'categories' && (
                    <td>{record.is_active ? 'Active' : 'Inactive'}</td>
                  )}
                  <td>
                    <div className="admin-row-actions">
                      <button
                        type="button"
                        onClick={() => {
                          setMessage('')
                          setEditor(record)
                        }}
                        aria-label={`Edit ${record.name || record.academic_year}`}
                      >
                        Edit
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
                        aria-label={`${resource === 'categories' ? 'Deactivate' : 'Delete'} ${record.name || record.academic_year}`}
                      >
                        {resource === 'categories' ? 'Deactivate' : 'Delete'}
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
