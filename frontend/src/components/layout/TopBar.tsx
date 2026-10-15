import { useState } from 'react';
import { Link } from 'react-router-dom';
import { LogIn, LogOut, Shield } from 'lucide-react';
import { ROLE_LABEL } from '@/app/navigation';
import { useIncident } from '@/state/IncidentContext';
import { useLanguage, LANGUAGE_NAMES } from '@/state/LanguageContext';
import { useSession } from '@/state/SessionContext';
import { useToast } from '@/state/ToastContext';
import { Button } from '@/components/ui/Button';
import { ThemeSwitch } from './ThemeSwitch';
import { SignInDialog } from './SignInDialog';
import { RoleSwitch } from './RoleSwitch';

const DATA_MODE_LABEL = { live: 'Live evidence', synthetic: 'Fictional scenario', archive: 'Historical archive' } as const;

export function TopBar() {
  const { user, role, logout, authMode } = useSession();
  const { incidents, incident, select } = useIncident();
  const { language, languages, setLanguage } = useLanguage();
  const toast = useToast();
  const [signingIn, setSigningIn] = useState(false);

  return (
    <header className="topbar">
      <Link to="/" className="brand" aria-label="SIGNAL home">
        <span className="brand__mark" aria-hidden><Shield size={20} /></span>
        <span><strong>SIGNAL</strong><small>Disaster information trust</small></span>
      </Link>

      <div className="topbar__context">
        <select className="select" aria-label="Incident" value={incident?.incident_key ?? ''} onChange={e => select(e.target.value)} disabled={!incidents.length}>
          {incidents.map(i => <option key={i.incident_key} value={i.incident_key}>{i.name}</option>)}
        </select>
        {incident && <span className={`mode-pill mode-pill--${incident.data_mode}`}>{DATA_MODE_LABEL[incident.data_mode]}</span>}
      </div>

      <div className="topbar__actions">
        {languages.length > 1 && (
          <select className="select select--compact" aria-label="Language" value={language} onChange={e => setLanguage(e.target.value as typeof language)}>
            {languages.map(code => <option key={code} value={code}>{LANGUAGE_NAMES[code]}</option>)}
          </select>
        )}
        <ThemeSwitch />
        {authMode === 'demo' ? <RoleSwitch /> : user ? (
          <div className="session">
            <span className="session__who"><strong>{user.name}</strong><small>{ROLE_LABEL[role]}</small></span>
            <Button small variant="quiet" onClick={() => logout().then(() => toast.show('Signed out.'))}><LogOut size={14} aria-hidden /> Sign out</Button>
          </div>
        ) : (
          <Button small onClick={() => setSigningIn(true)}><LogIn size={14} aria-hidden /> Staff sign-in</Button>
        )}
      </div>
      <SignInDialog open={signingIn} onClose={() => setSigningIn(false)} />
    </header>
  );
}
