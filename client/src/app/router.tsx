import { Navigate, createBrowserRouter, useParams } from 'react-router-dom'
import { AppLayout } from './layouts/AppLayout'
import { PublicLayout } from './layouts/PublicLayout'
import { EditorPage } from '@/modules/editor/pages/EditorPage'
import { BillingPage } from '@/modules/billing/pages/BillingPage'
import { useFeatures } from '@/modules/features/hooks'
import { WorkspacesPage } from '@/modules/workspace/pages/WorkspacesPage'
import { GuidePage } from '@/modules/guide/pages/GuidePage'
import { HomePage } from './pages/HomePage'
import { NotFoundPage } from './pages/NotFoundPage'

function EditorRoute() {
  const { id } = useParams<{ id: string }>()
  return <EditorPage key={id} />
}

function BillingRoute() {
  const { billing_enabled } = useFeatures()
  return billing_enabled ? <BillingPage /> : <Navigate to="/app" replace />
}

export const router = createBrowserRouter([
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/guide', element: <GuidePage /> },
    ],
  },
  {
    element: <AppLayout />,
    children: [
      { path: '/app', element: <WorkspacesPage /> },
      { path: '/app/:id', element: <EditorRoute /> },
      { path: '/billing', element: <BillingRoute /> },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
])
