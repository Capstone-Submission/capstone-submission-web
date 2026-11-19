import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import './index.css'
import App, { CatalogPage } from './App.jsx'
import Login from './Login.jsx'
import ProjectDetail from './ProjectDetail.jsx'

const router = createBrowserRouter([
  {
    path: '/',
    Component: App,
    children: [
      { index: true, Component: CatalogPage },
      { path: 'login', Component: Login },
      { path: 'proyek/:projectId', Component: ProjectDetail },
      { path: '*', Component: ProjectDetail },
    ],
  },
])

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
