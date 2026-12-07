import * as React from 'react'
import { createBrowserRouter, Navigate } from 'react-router'
import { AppShell } from '@/app/layout/AppShell'
import { SiteLayout } from '@/app/layout/SiteLayout'
// The landing page is the main SEO entry point: bundle it eagerly so it renders without a loading step.
import LandingRoute from '@/routes/LandingRoute'
import { Skeleton } from '@/components/ui/misc'

// Route-based code splitting: Dashboard stays tiny; heavy PDF/OCR/AI routes load on demand.
const DashboardRoute = React.lazy(() => import('@/routes/DashboardRoute'))
const ToolsRoute = React.lazy(() => import('@/routes/ToolsRoute'))
const WorkspaceRoute = React.lazy(() => import('@/routes/WorkspaceRoute'))
const MergeRoute = React.lazy(() => import('@/routes/MergeRoute'))
const SplitRoute = React.lazy(() => import('@/routes/SplitRoute'))
const CompressRoute = React.lazy(() => import('@/routes/CompressRoute'))
const SignRoute = React.lazy(() => import('@/routes/SignRoute'))
const OcrRoute = React.lazy(() => import('@/routes/OcrRoute'))
const ConvertRoute = React.lazy(() => import('@/routes/ConvertRoute'))
const EnhanceRoute = React.lazy(() => import('@/routes/EnhanceRoute'))
const AiRoute = React.lazy(() => import('@/routes/AiRoute'))
const TranslateRoute = React.lazy(() => import('@/routes/TranslateRoute'))
const ModelsRoute = React.lazy(() => import('@/routes/ModelsRoute'))
const ProtectRoute = React.lazy(() => import('@/routes/ProtectRoute'))
const ExtractRoute = React.lazy(() => import('@/routes/ExtractRoute'))
const MarkdownRoute = React.lazy(() => import('@/routes/MarkdownRoute'))
const LatexRoute = React.lazy(() => import('@/routes/LatexRoute'))
const CompareRoute = React.lazy(() => import('@/routes/CompareRoute'))
const TemplatesRoute = React.lazy(() => import('@/routes/TemplatesRoute'))
const MediaRoute = React.lazy(() => import('@/routes/MediaRoute'))
const OrganizeRoute = React.lazy(() => import('@/routes/OrganizeRoute'))
const FormsRoute = React.lazy(() => import('@/routes/FormsRoute'))
const BookmarksRoute = React.lazy(() => import('@/routes/BookmarksRoute'))
const ScanRoute = React.lazy(() => import('@/routes/ScanRoute'))
const WorkflowsRoute = React.lazy(() => import('@/routes/WorkflowsRoute'))
const SettingsRoute = React.lazy(() => import('@/routes/SettingsRoute'))
const PrivacyRoute = React.lazy(() => import('@/routes/PrivacyRoute'))

function RouteFallback() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="pf-delayed-in mx-auto w-full max-w-[1320px] space-y-8 px-4 py-8 md:px-8 lg:py-10"
    >
      <div className="space-y-3">
        <Skeleton className="h-6 w-48 rounded-full" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-4 w-full max-w-xl" />
      </div>
      <Skeleton className="h-44 w-full rounded-2xl" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
      </div>
    </div>
  )
}

function wrap(Component: React.LazyExoticComponent<() => React.JSX.Element>) {
  return (
    <React.Suspense fallback={<RouteFallback />}>
      <Component />
    </React.Suspense>
  )
}

export const router = createBrowserRouter([
  // Public landing page with its own top-nav layout
  {
    path: '/',
    element: <SiteLayout />,
    children: [{ index: true, element: <LandingRoute /> }],
  },
  // The app itself: sidebar shell around the dashboard and every tool
  {
    element: <AppShell />,
    children: [
      { path: 'dashboard', element: wrap(DashboardRoute) },
      { path: 'tools', element: wrap(ToolsRoute) },
      { path: 'workspace', element: wrap(WorkspaceRoute) },
      { path: 'merge', element: wrap(MergeRoute) },
      { path: 'split', element: wrap(SplitRoute) },
      { path: 'compress', element: wrap(CompressRoute) },
      { path: 'sign', element: wrap(SignRoute) },
      { path: 'ocr', element: wrap(OcrRoute) },
      { path: 'convert', element: wrap(ConvertRoute) },
      { path: 'enhance', element: wrap(EnhanceRoute) },
      { path: 'ai', element: wrap(AiRoute) },
      { path: 'translate', element: wrap(TranslateRoute) },
      { path: 'models', element: wrap(ModelsRoute) },
      { path: 'protect', element: wrap(ProtectRoute) },
      { path: 'extract', element: wrap(ExtractRoute) },
      { path: 'markdown', element: wrap(MarkdownRoute) },
      { path: 'latex', element: wrap(LatexRoute) },
      { path: 'compare', element: wrap(CompareRoute) },
      { path: 'templates', element: wrap(TemplatesRoute) },
      { path: 'media', element: wrap(MediaRoute) },
      { path: 'organize', element: wrap(OrganizeRoute) },
      { path: 'forms', element: wrap(FormsRoute) },
      { path: 'bookmarks', element: wrap(BookmarksRoute) },
      { path: 'scan', element: wrap(ScanRoute) },
      { path: 'workflows', element: wrap(WorkflowsRoute) },
      { path: 'settings', element: wrap(SettingsRoute) },
      { path: 'privacy', element: wrap(PrivacyRoute) },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
])
