import { Outlet } from 'react-router-dom';
import { useIncident } from '@/state/IncidentContext';
import { EmptyState } from '@/components/ui/EmptyState';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

/** Frame for every signed-in or public screen: top bar, navigation, and the routed page. */
export function AppShell() {
  const { incident } = useIncident();
  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <TopBar />
      <div className="shell__body">
        <Sidebar />
        <main id="main" className="shell__main" tabIndex={-1}>
          {incident
            ? <Outlet />
            : <EmptyState title="No incident available">There is no incident you can view yet. Register an incident and its ingestion channels to begin.</EmptyState>}
          <footer className="shell__footer">Freshness describes how old evidence is. It does not establish safety.</footer>
        </main>
      </div>
    </div>
  );
}
