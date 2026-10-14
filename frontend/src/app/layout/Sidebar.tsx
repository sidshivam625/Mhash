import React from 'react';
import { useDemoRole } from '../access/DemoRoleContext';
import { UserRole, ROLE_CONFIGS } from '../../types/role';
import {
  Users,
  Search,
  Truck,
  LayoutDashboard,
  FileCheck2,
  MapPin,
  BookmarkCheck,
  Layers,
  ListTodo,
  History,
  Activity,
  ClipboardList,
  PlusCircle,
  Clock
} from 'lucide-react';

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ size: number; className?: string }>;
}

export const Sidebar: React.FC = () => {
  const { role, setRole, currentView, setCurrentView } = useDemoRole();

  // Navigation configurations
  const publicNav: NavItem[] = [
    { id: 'overview', label: 'Situation Overview', icon: LayoutDashboard },
    { id: 'updates', label: 'Official Updates', icon: FileCheck2 },
    { id: 'areas', label: 'Area Status', icon: MapPin },
    { id: 'following', label: 'Followed Incidents', icon: BookmarkCheck }
  ];

  const analystNav: NavItem[] = [
    { id: 'overview', label: 'Analysis Overview', icon: LayoutDashboard },
    { id: 'evidence', label: 'Evidence Explorer', icon: Layers },
    { id: 'tasks', label: 'Verification Queue', icon: ListTodo },
    { id: 'replay', label: 'Replay & Evaluation', icon: History },
    { id: 'sources', label: 'Source Health', icon: Activity }
  ];

  const responderNav: NavItem[] = [
    // Responders inherit ALL analyst links
    ...analystNav,
    // Plus 3 field workflows
    { id: 'field-tasks', label: 'My Field Tasks', icon: ClipboardList },
    { id: 'submit', label: 'Submit Observation', icon: PlusCircle },
    { id: 'submissions', label: 'My Submissions', icon: Clock }
  ];

  const activeNavItems = role === 'public' ? publicNav : role === 'analyst' ? analystNav : responderNav;

  return (
    <aside
      style={{
        width: 'var(--sidebar-width)',
        backgroundColor: 'var(--color-bg-surface)',
        borderRight: '1px solid var(--color-border)',
        display: 'flex',
        flexDirection: 'column',
        padding: 'var(--space-5) var(--space-3)',
        gap: 'var(--space-4)',
        minHeight: 'calc(100vh - var(--header-height))'
      }}
      aria-label="Workspace navigation"
    >
      {/* Role Preview Switcher Section */}
      <div>
        <div
          style={{
            fontSize: 'var(--font-size-xs)',
            fontWeight: 'var(--font-weight-bold)',
            color: 'var(--color-text-muted)',
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
            padding: '0 var(--space-2) var(--space-2)'
          }}
        >
          Preview Workspace Role
        </div>

        <div
          style={{
            backgroundColor: 'var(--color-bg-surface-muted)',
            borderRadius: 'var(--radius-lg)',
            padding: '4px',
            display: 'flex',
            flexDirection: 'column',
            gap: '3px',
            border: '1px solid var(--color-border)'
          }}
        >
          {(['public', 'analyst', 'responder'] as UserRole[]).map((r) => {
            const isActive = role === r;
            const Icon = r === 'public' ? Users : r === 'analyst' ? Search : Truck;
            return (
              <button
                key={r}
                onClick={() => setRole(r)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-2)',
                  padding: '8px var(--space-2)',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: isActive ? 'var(--color-bg-surface)' : 'transparent',
                  color: isActive ? 'var(--color-navy-900)' : 'var(--color-text-secondary)',
                  fontWeight: isActive ? 'var(--font-weight-bold)' : 'var(--font-weight-medium)',
                  boxShadow: isActive ? 'var(--shadow-xs)' : 'none',
                  border: isActive ? '1px solid var(--color-border)' : '1px solid transparent',
                  transition: 'all var(--transition-fast)',
                  textAlign: 'left',
                  fontSize: 'var(--font-size-sm)'
                }}
                aria-pressed={isActive}
              >
                <div
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: isActive ? 'var(--color-accent-blue-subtle)' : 'var(--color-bg-surface)',
                    color: isActive ? 'var(--color-accent-blue)' : 'var(--color-text-muted)',
                    display: 'grid',
                    placeItems: 'center'
                  }}
                >
                  <Icon size={14} />
                </div>
                <span>{ROLE_CONFIGS[r].label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Role Navigation Links */}
      <nav style={{ display: 'flex', flexDirection: 'column', gap: '3px', flex: 1 }}>
        <div
          style={{
            fontSize: 'var(--font-size-xs)',
            fontWeight: 'var(--font-weight-bold)',
            color: 'var(--color-text-muted)',
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
            padding: 'var(--space-2) var(--space-2) var(--space-1)'
          }}
        >
          {ROLE_CONFIGS[role].label} Views
        </div>

        {activeNavItems.map((item) => {
          const isActive = currentView === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setCurrentView(item.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-3)',
                padding: '9px var(--space-3)',
                borderRadius: 'var(--radius-md)',
                backgroundColor: isActive ? 'var(--color-accent-blue-subtle)' : 'transparent',
                color: isActive ? 'var(--color-accent-blue)' : 'var(--color-text-secondary)',
                fontWeight: isActive ? 'var(--font-weight-bold)' : 'var(--font-weight-medium)',
                fontSize: 'var(--font-size-sm)',
                textAlign: 'left',
                transition: 'all var(--transition-fast)'
              }}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon size={16} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Disclaimer Card */}
      <div
        style={{
          border: '1px solid var(--color-accent-blue-border)',
          backgroundColor: 'var(--color-accent-blue-subtle)',
          borderRadius: 'var(--radius-md)',
          padding: 'var(--space-3)',
          fontSize: 'var(--font-size-xs)',
          color: 'var(--color-text-secondary)'
        }}
      >
        <div style={{ fontWeight: 'var(--font-weight-bold)', color: 'var(--color-navy-900)', marginBottom: '3px' }}>
          Interactive Demo
        </div>
        <div>
          Records and assessments are illustrative prototypes. All actions update local demonstration state only.
        </div>
      </div>
    </aside>
  );
};
