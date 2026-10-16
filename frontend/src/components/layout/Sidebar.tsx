import { NavLink } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { NAV_SECTIONS } from '@/app/navigation';
import { useSession } from '@/state/SessionContext';
import { useLanguage } from '@/state/LanguageContext';

export function Sidebar() {
  const { role } = useSession();
  const { t } = useLanguage();
  const sections = NAV_SECTIONS
    .map(section => ({ ...section, items: section.items.filter(item => item.roles.includes(role)) }))
    .filter(section => section.items.length > 0);

  return (
    <aside className="sidebar" aria-label={t('Workspace navigation')}>
      <nav className="sidebar__nav">
        {sections.map(section => (
          <div key={section.title} className="sidebar__section">
            <div className="sidebar__heading">{t(section.title as Parameters<typeof t>[0])}</div>
            {section.items.map(({ path, label, icon: Icon }) => (
              <NavLink key={path} to={path} className={({ isActive }) => `sidebar__link${isActive ? ' is-active' : ''}`}>
                <Icon size={16} aria-hidden />
                <span>{t(label as Parameters<typeof t>[0])}</span>
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="sidebar__note">
        <strong><ShieldAlert size={14} aria-hidden /> {t('Information trust, not safety')}</strong>
        <p>{t('Shows how old the evidence is, where it disagrees, and where nobody is reporting. It never says a place is safe.')}</p>
      </div>
    </aside>
  );
}
