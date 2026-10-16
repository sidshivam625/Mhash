import { ClipboardCheck, Search, Users } from 'lucide-react';
import { HOME_PATH, ROLE_LABEL } from '@/app/navigation';
import { useNavigate } from 'react-router-dom';
import { useSession, type ViewerRole } from '@/state/SessionContext';
import { useToast } from '@/state/ToastContext';
import { useLanguage } from '@/state/LanguageContext';

const OPTIONS: { role: ViewerRole; label: string; Icon: typeof Users }[] = [
  { role: 'public', label: 'Public', Icon: Users },
  { role: 'analyst', label: ROLE_LABEL.analyst, Icon: Search },
  { role: 'responder', label: 'Responder', Icon: ClipboardCheck }
];

/**
 * Demo roles: pick who you are acting as, no key needed. The server only offers this when it was started with
 * AUTH_MODE=demo, and it says so on screen. Real sign-in will replace this control.
 */
export function RoleSwitch() {
  const { role, switchRole } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const { t } = useLanguage();

  async function choose(next: ViewerRole) {
    if (next === role) return;
    try {
      await switchRole(next);
      navigate(HOME_PATH[next]);
    } catch (error) {
      toast.show(error instanceof Error ? error.message : 'Could not switch role.', 'warning');
    }
  }

  return (
    <div className="role-switch">
      <span className="role-switch__label" title={t('Roles are not authenticated in this mode')}>{t('Demo roles')}</span>
      <div className="segmented" role="group" aria-label={t('Act as')}>
        {OPTIONS.map(({ role: option, label, Icon }) => (
          <button key={option} type="button" className={`segmented__option${role === option ? ' is-active' : ''}`}
            aria-pressed={role === option} onClick={() => choose(option)}>
            <Icon size={13} aria-hidden /><span>{t(label as Parameters<typeof t>[0])}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
