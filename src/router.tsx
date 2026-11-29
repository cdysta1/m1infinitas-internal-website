import { lazy, Suspense, type ReactNode } from 'react';
import { createHashRouter, Navigate } from 'react-router-dom';
import { RequireAuth, RedirectIfAuthed } from '@/components/layout/RequireAuth';

const LoginPage = lazy(() => import('@/pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('@/pages/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const GalleryPage = lazy(() => import('@/pages/GalleryPage').then((m) => ({ default: m.GalleryPage })));
const MembersPage = lazy(() => import('@/pages/MembersPage').then((m) => ({ default: m.MembersPage })));
const ProjectDetailPage = lazy(() => import('@/pages/ProjectDetailPage').then((m) => ({ default: m.ProjectDetailPage })));
const MePage = lazy(() => import('@/pages/MePage').then((m) => ({ default: m.MePage })));

function LazyRoute({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[60dvh] items-center justify-center bg-background text-sm text-muted-foreground">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-muted-foreground/25 border-t-foreground/70" />
        </div>
      }
    >
      {children}
    </Suspense>
  );
}

// Hash router so static hosting (GitHub Pages & Cloudflare Pages) handles deep links
// cleanly with route-level code splitting for faster initial loads.
export const router = createHashRouter([
  {
    path: '/login',
    element: (
      <RedirectIfAuthed>
        <LazyRoute>
          <LoginPage />
        </LazyRoute>
      </RedirectIfAuthed>
    ),
  },
  {
    path: '/register',
    element: (
      <RedirectIfAuthed>
        <LazyRoute>
          <RegisterPage />
        </LazyRoute>
      </RedirectIfAuthed>
    ),
  },
  {
    path: '/',
    element: (
      <RequireAuth>
        <LazyRoute>
          <GalleryPage />
        </LazyRoute>
      </RequireAuth>
    ),
  },
  {
    path: '/members',
    element: (
      <RequireAuth>
        <LazyRoute>
          <MembersPage />
        </LazyRoute>
      </RequireAuth>
    ),
  },
  {
    path: '/members/search',
    element: <Navigate to="/members" replace />,
  },
  {
    path: '/projects/:id',
    element: (
      <RequireAuth>
        <LazyRoute>
          <ProjectDetailPage />
        </LazyRoute>
      </RequireAuth>
    ),
  },
  {
    path: '/me',
    element: (
      <RequireAuth>
        <LazyRoute>
          <MePage />
        </LazyRoute>
      </RequireAuth>
    ),
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);
