import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/ui/EmptyState';
import { CardPage } from '@/features/card/CardPage';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { IncidentProvider } from '@/state/IncidentContext';
import { LanguageProvider } from '@/state/LanguageContext';
import { ReportProvider } from '@/state/ReportContext';
import { SessionProvider, useSession } from '@/state/SessionContext';
import { ThemeProvider } from '@/state/ThemeContext';
import { ToastProvider } from '@/state/ToastContext';
import { allowedPaths, HOME_PATH } from './navigation';
import { PAGES } from './routes';

const ExplorePage = lazy(() => import('@/features/public/ExplorePage').then(module => ({ default: module.ExplorePage })));

class ExploreRouteBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('The explore route failed to render.', error, info); }
  render() {
    return this.state.failed
      ? <main className="explore-page"><div className="explore-route-error"><h1>Explore could not load</h1><p>Open the browser console for the error, then reload this page.</p></div></main>
      : this.props.children;
  }
}

/**
 * Shows a screen only to the roles it is meant for. This is a courtesy, not security: the server checks the session
 * on every request, and a hidden screen never protected anything.
 */
function RequireRole({ path, children }: { path: string; children: ReactNode }) {
  const { role } = useSession();
  if (allowedPaths(role).includes(path)) return <>{children}</>;
  return (
    <EmptyState title="This screen is not available to you">
      {role === 'public' ? 'It is for signed-in staff. Use "Staff sign-in" at the top of the page.' : 'It belongs to a different role.'}
    </EmptyState>
  );
}

function AppRoutes() {
  const { role } = useSession();
  return (
    <Routes>
      <Route path="/c/:code" element={<main className="card-main"><CardPage /></main>} />
      <Route path="/explore" element={<RequireRole path="/explore"><ExploreRouteBoundary><Suspense fallback={<LoadingBlock label="Loading the global incident view…" />}><ExplorePage /></Suspense></ExploreRouteBoundary></RequireRole>} />
      <Route element={<AppShell />}>
        <Route index element={<Navigate to={HOME_PATH[role]} replace />} />
        {Object.entries(PAGES).map(([path, page]) => <Route key={path} path={path} element={<RequireRole path={path}>{page}</RequireRole>} />)}
        <Route path="*" element={<EmptyState title="Page not found">There is nothing at this address.</EmptyState>} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <ThemeProvider>
          <LanguageProvider>
            <ToastProvider>
              <IncidentProvider>
                <ReportProvider>
                  <AppRoutes />
                </ReportProvider>
              </IncidentProvider>
            </ToastProvider>
          </LanguageProvider>
        </ThemeProvider>
      </SessionProvider>
    </BrowserRouter>
  );
}
