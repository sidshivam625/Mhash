// Who is using the app, and the registry data every screen needs (incidents, variables, units).
// The role comes from the server's session. Hiding a menu item here is a courtesy: the server refuses the request
// regardless, and that refusal is what actually protects the data.
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { workspaceApi } from '@/api/workspaceApi';
import type { AuthMode, Bootstrap, Role, SessionUser } from '@/api/types/workspace';
import { useAsync } from '@/hooks/useAsync';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';

export type ViewerRole = Role | 'public';

interface SessionValue {
  bootstrap: Bootstrap;
  user: SessionUser | null;
  role: ViewerRole;
  authMode: AuthMode;
  /** Demo mode only: act as this role, or as the public (null). */
  switchRole: (role: ViewerRole) => Promise<void>;
  login: (accessKey: string) => Promise<void>;
  logout: () => Promise<void>;
  reload: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const boot = useAsync(signal => workspaceApi.bootstrap(signal), []);
  const { reload } = boot;

  const login = useCallback(async (accessKey: string) => { await workspaceApi.login(accessKey); reload(); }, [reload]);
  const logout = useCallback(async () => { await workspaceApi.logout(); reload(); }, [reload]);
  const switchRole = useCallback(async (role: ViewerRole) => {
    if (role === 'public') await workspaceApi.logout(); else await workspaceApi.demoLogin(role);
    reload();
  }, [reload]);

  const value = useMemo<SessionValue | null>(() => boot.data && ({
    bootstrap: boot.data, user: boot.data.user, role: boot.data.user?.role ?? 'public', authMode: boot.data.auth_mode, switchRole, login, logout, reload
  }), [boot.data, login, logout, switchRole, reload]);

  if (!value) {
    return boot.error
      ? <ErrorState title="The workspace could not be reached" message={boot.error.message} onRetry={reload} />
      : <LoadingBlock label="Connecting to the evidence workspace…" />;
  }
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used inside <SessionProvider>.');
  return context;
}
