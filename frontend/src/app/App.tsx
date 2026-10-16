import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { SignInNotice } from '@/components/layout/SignInNotice';
import { EmptyState } from '@/components/ui/EmptyState';
import { CardPage } from '@/features/card/CardPage';
import { IncidentProvider } from '@/state/IncidentContext';
import { AssistantConversationProvider } from '@/state/AssistantConversationContext';
import { LanguageProvider } from '@/state/LanguageContext';
import { ReportProvider } from '@/state/ReportContext';
import { SessionProvider, useSession } from '@/state/SessionContext';
import { ThemeProvider } from '@/state/ThemeContext';
import { ToastProvider } from '@/state/ToastContext';
import { allowedPaths, HOME_PATH } from './navigation';
import { PAGES } from './routes';

/**
 * Shows a screen only to the roles it is meant for. This is a courtesy, not security: the server checks the session
 * on every request, and a hidden screen never protected anything.
 */
function RequireRole({ path, children }: { path: string; children: ReactNode }) {
  const { role, authMode } = useSession();
  if (allowedPaths(role).includes(path)) return <>{children}</>;
  return (
    <EmptyState title="This screen is not available to you">
      {role === 'public'
        ? (authMode === 'demo' ? 'It is for staff. Switch to Analyst or Responder with "Demo roles" at the top of the page.' : authMode === 'none' ? 'It is for staff, and staff sign-in is not set up on this site yet.' : 'It is for signed-in staff. Use "Staff sign-in" at the top of the page.')
        : 'It belongs to a different role.'}
    </EmptyState>
  );
}

function AppRoutes() {
  const { role } = useSession();
  return (
    <Routes>
      <Route path="/c/:code" element={<main className="card-main"><CardPage /></main>} />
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
              <SignInNotice />
              <IncidentProvider>
                <AssistantConversationProvider>
                  <ReportProvider>
                    <AppRoutes />
                  </ReportProvider>
                </AssistantConversationProvider>
              </IncidentProvider>
            </ToastProvider>
          </LanguageProvider>
        </ThemeProvider>
      </SessionProvider>
    </BrowserRouter>
  );
}
