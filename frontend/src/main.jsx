import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom'
import './index.css'
import App from './App.jsx'
import CatalogPage from './CatalogPage.jsx'
import Login from './Login.jsx'
import ProjectDetail from './ProjectDetail.jsx'
import AdminLayout from './admin/AdminLayout.jsx'
import UsersPage from './admin/UsersPage.jsx'
import ImportPage from './admin/ImportPage.jsx'
import MasterDataPage from './admin/MasterDataPage.jsx'
import ProjectsPage from './admin/ProjectsPage.jsx'
import SettingsPage from './admin/SettingsPage.jsx'
import FormDeadlinesPage from './admin/FormDeadlinesPage.jsx'
import GroupsPage from './admin/GroupsPage.jsx'
import PeerReviewsPage from './admin/PeerReviewsPage.jsx'
import CommentsPage from './admin/CommentsPage.jsx'
import AuditPage from './admin/AuditPage.jsx'
import RequireRole from './RequireRole.jsx'
import StudentLayout from './workflow/StudentLayout.jsx'
import StudentDashboard from './workflow/StudentDashboard.jsx'
import StudentForm from './workflow/StudentForm.jsx'
import StatementLetter from './workflow/StatementLetter.jsx'
import AdvisorGroups from './workflow/AdvisorGroups.jsx'
import AdvisorReview from './workflow/AdvisorReview.jsx'

const router = createBrowserRouter([
  {
    path: '/',
    Component: App,
    children: [
      { index: true, Component: CatalogPage },
      { path: 'login', Component: Login },
      { path: 'proyek/:projectId', Component: ProjectDetail },
      {
        element: <RequireRole roles={['student']} />,
        children: [
          {
            path: 'student',
            Component: StudentLayout,
            children: [
              { index: true, Component: StudentDashboard },
              { path: 'forms/:stageNo', Component: StudentForm },
              { path: 'statement-letter', Component: StatementLetter },
            ],
          },
        ],
      },
      {
        element: <RequireRole roles={['staff', 'super_admin']} />,
        children: [
          { path: 'advisor', Component: AdvisorGroups },
          { path: 'advisor/groups/:projectId', Component: AdvisorReview },
        ],
      },
      {
        path: 'admin',
        Component: AdminLayout,
        children: [
          { index: true, element: <Navigate to="users" replace /> },
          { path: 'users', Component: UsersPage },
          { path: 'users/import', Component: ImportPage },
          { path: 'groups', Component: GroupsPage },
          { path: 'projects', Component: ProjectsPage },
          { path: 'form-stages', Component: FormDeadlinesPage },
          {
            path: 'categories',
            element: <MasterDataPage key="categories" resource="categories" />,
          },
          {
            path: 'study-programs',
            element: (
              <MasterDataPage key="study-programs" resource="study-programs" />
            ),
          },
          {
            path: 'periods',
            element: <MasterDataPage key="periods" resource="periods" />,
          },
          { path: 'settings', Component: SettingsPage },
          { path: 'peer-reviews', Component: PeerReviewsPage },
          { path: 'comments', Component: CommentsPage },
          { path: 'audit-logs', Component: AuditPage },
        ],
      },
      { path: '*', Component: ProjectDetail },
    ],
  },
])

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
