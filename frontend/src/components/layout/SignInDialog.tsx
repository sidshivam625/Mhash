import { Dialog } from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { useSession } from '@/state/SessionContext';
import { useLanguage } from '@/state/LanguageContext';

/**
 * Staff sign in with a Google account. The button is an ordinary link to the server, which sends the browser to Google
 * and brings it back signed in (see app/auth.js). No Google script runs in this page, and no key or token is typed or kept here.
 * Which role a person gets is decided by the server from their e-mail address; nothing chosen on this page grants access.
 */
export function SignInDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { authMode } = useSession();
  const { t } = useLanguage();

  return (
    <Dialog open={open} onClose={onClose} title={t('Staff sign-in')} subtitle={t('For analysts and first-hand responders. Everyone else can use the app without signing in.')}>
      <div className="stack">
        {authMode === 'google' ? (
          <>
            <p className="muted">{t('Use the Google account your organisation registered. You will come back here signed in.')}</p>
            <a className="btn" href="/api/auth/google/start" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, justifyContent: 'center' }}>
              <GoogleMark /> {t('Continue with Google')}
            </a>
            <p className="muted">{t('If your account is not on the staff list you will be told so. Ask an administrator to add your e-mail address.')}</p>
          </>
        ) : (
          <p className="muted">{t('Staff sign-in is not set up on this site yet, so staff screens are closed. Public pages work without signing in.')}</p>
        )}
        <div className="row row--end"><Button onClick={onClose}>{t('Close')}</Button></div>
      </div>
    </Dialog>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.1 5.5c4.2-3.8 6.6-9.5 6.6-16.9z" />
      <path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-2.9-.8-4.7s.3-3.3.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.1-5.5c-2 1.3-4.6 2.2-8.8 2.2-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}
