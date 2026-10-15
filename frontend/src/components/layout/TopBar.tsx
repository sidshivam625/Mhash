import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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

// What the server says when it sends the browser back from Google (?sign_in=…). Plain reasons, never account details.
const SIGN_IN_NOTICE: Record<string, [string, 'warning' | 'info']> = {
  denied: ['That Google account is not on the staff list. Ask an administrator to add your e-mail address.', 'warning'],
  unverified: ['Google has not verified that e-mail address, so it cannot be used to sign in.', 'warning'],
  expired: ['That sign-in took too long or was started in another window. Please try again.', 'warning'],
  failed: ['Google sign-in did not complete. Please try again.', 'warning'],
  cancelled: ['Sign-in was cancelled.', 'info'],
  off: ['Staff sign-in is not set up on this site yet.', 'info']
};

const DATA_MODE_LABEL = { live: 'Live evidence', synthetic: 'Fictional scenario', archive: 'Historical archive' } as const;

export function TopBar() {
  const { user, role, logout, authMode } = useSession();
  const { incidents, incident, select } = useIncident();
  const { language, languages, setLanguage } = useLanguage();
  const toast = useToast();
  const [signingIn, setSigningIn] = useState(false);
  const [params, setParams] = useSearchParams();

  useEffect(() => {
    const reason = params.get('sign_in');
    if (reason === null) return;
    const notice = SIGN_IN_NOTICE[reason];
    if (notice) toast.show(notice[0], notice[1]);
    setParams(previous => { previous.delete('sign_in'); return previous; }, { replace: true });
  }, [params, setParams, toast]);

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
