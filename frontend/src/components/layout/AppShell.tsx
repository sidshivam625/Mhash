import { Outlet } from 'react-router-dom';
import { useIncident } from '@/state/IncidentContext';
import { EmptyState } from '@/components/ui/EmptyState';
import { useLanguage } from '@/state/LanguageContext';
import { AssistantDock } from '@/features/assistant/AssistantDock';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

/** Frame for every signed-in or public screen: top bar, navigation, and the routed page. */
export function AppShell() {
  const { incident } = useIncident();
  const { t } = useLanguage();
  return (
    <div className="shell">
      <a className="skip-link" href="#main">{t('Skip to content')}</a>
      <TopBar />
      <div className="shell__body">
        <Sidebar />
        <main id="main" className="shell__main" tabIndex={-1}>
          {incident
            // Keyed by incident: a page keeps local state (an answer, a checked message, a half-typed form), and none of it describes the next incident.
            ? <Outlet key={incident.incident_key} />
            : <EmptyState title={t('No incident available')}>{t('There is no incident you can view yet. Register an incident and its ingestion channels to begin.')}</EmptyState>}
          <footer className="shell__footer">{t('Freshness describes how old evidence is. It does not establish safety.')}</footer>
        </main>
      </div>
      <AssistantDock />
    </div>
  );
}
