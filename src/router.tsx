import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { createHashRouter, Navigate, Outlet } from 'react-router-dom';
import { useI18n } from '@/app/I18nProvider';
import { RequireAuth, RedirectIfAuthed } from '@/components/layout/RequireAuth';
import { Button } from '@/components/ui/button';
import { GalleryPage } from '@/pages/GalleryPage';

const CHUNK_RELOAD_KEY = 'm1:chunk-reload-at';

function tryOneTimeReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
    if (Date.now() - last < 15_000) return false;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    // Proceed even if sessionStorage is unavailable.
  }
  window.location.reload();
  return true;
}

function lazyWithRetry<T extends ComponentType<unknown>>(
  importer: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    const delays = [400, 1000];
    let lastError: unknown;
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (attempt < delays.length) {
          await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
        }
      }
    }
    // Stale chunk hash after a new deploy or persistent fetch error: reload once cleanly.
    if (tryOneTimeReload()) {
      return new Promise<{ default: T }>(() => {
        // Page is reloading.
      });
    }
    throw lastError;
  });
}

const LoginPage = lazyWithRetry(() => import('@/pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazyWithRetry(() => import('@/pages/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const MembersPage = lazyWithRetry(() => import('@/pages/MembersPage').then((m) => ({ default: m.MembersPage })));
const ProjectDetailPage = lazyWithRetry(() => import('@/pages/ProjectDetailPage').then((m) => ({ default: m.ProjectDetailPage })));
const MePage = lazyWithRetry(() => import('@/pages/MePage').then((m) => ({ default: m.MePage })));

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

function RouteErrorBoundary() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-background px-6 text-center">
      <div className="max-w-xs space-y-3">
        <div className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
          M1 Infinitas
        </div>
        <h1 className="text-base font-semibold text-foreground">{t('页面加载受阻')}</h1>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t('可能是网络波动或站点刚发布了新版本，点下面按钮刷新即可恢复。')}
        </p>
        <div className="pt-2">
          <Button
            type="button"
            size="sm"
            className="rounded-full px-5"
            onClick={() => window.location.reload()}
          >
            {t('重新加载')}
          </Button>
        </div>
      </div>
    </div>
  );
}

function RootLayout() {
  return <Outlet />;
}

// Hash router so static hosting (GitHub Pages & Cloudflare Pages) handles deep links
// cleanly, with GalleryPage loaded eagerly and secondary routes using retryable lazy chunks.
export const router = createHashRouter([
  {
    element: <RootLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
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
            <GalleryPage />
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
    ],
  },
]);
