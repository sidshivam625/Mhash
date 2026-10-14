import { NavLink } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { NAV_SECTIONS } from '@/app/navigation';
import { useSession } from '@/state/SessionContext';

export function Sidebar() {
  const { role } = useSession();
  const sections = NAV_SECTIONS
    .map(section => ({ ...section, items: section.items.filter(item => item.roles.includes(role)) }))
    .filter(section => section.items.length > 0);

  return (
    <aside className="sidebar" aria-label="Workspace navigation">
      <nav className="sidebar__nav">
        {sections.map(section => (
          <div key={section.title} className="sidebar__section">
            <div className="sidebar__heading">{section.title}</div>
            {section.items.map(({ path, label, icon: Icon }) => (
              <NavLink key={path} to={path} className={({ isActive }) => `sidebar__link${isActive ? ' is-active' : ''}`}>
                <Icon size={16} aria-hidden />
                <span>{label}</span>
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="sidebar__note">
        <strong><ShieldAlert size={14} aria-hidden /> Information trust, not safety</strong>
        <p>Shows how old the evidence is, where it disagrees, and where nobody is reporting. It never says a place is safe.</p>
      </div>
    </aside>
  );
}
