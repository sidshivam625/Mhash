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
  Clock,
  ShieldAlert,
  ChevronRight,
  Globe2
} from 'lucide-react';

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ size: number; className?: string; style?: React.CSSProperties }>;
  badge?: string;
}

export const Sidebar: React.FC = () => {
  const { role, setRole, currentView, setCurrentView } = useDemoRole();

  // Navigation configurations
  const publicNav: NavItem[] = [
    { id: 'explore', label: 'Global Explore', icon: Globe2 },
    { id: 'overview', label: 'Situation Overview', icon: LayoutDashboard },
    { id: 'updates', label: 'Official Updates', icon: FileCheck2 },
    { id: 'areas', label: 'Area Status', icon: MapPin },
    { id: 'following', label: 'Followed Incidents', icon: BookmarkCheck, badge: 'Watchlist' }
  ];

  const analystNav: NavItem[] = [
    { id: 'explore', label: 'Global Explore', icon: Globe2 },
    { id: 'overview', label: 'Analysis Overview', icon: LayoutDashboard },
    { id: 'evidence', label: 'Evidence Explorer', icon: Layers },
    { id: 'tasks', label: 'Verification Queue', icon: ListTodo, badge: '08' },
    { id: 'replay', label: 'Replay & Objective 4', icon: History, badge: 'Real Data' },
    { id: 'sources', label: 'Source Ingestion', icon: Activity }

  ];

  const responderNav: NavItem[] = [
    // Responders inherit ALL analyst links
    ...analystNav,
    // Plus 3 field workflows
    { id: 'field-tasks', label: 'My Field Tasks', icon: ClipboardList, badge: 'Active' },
    { id: 'submit', label: 'Submit Observation', icon: PlusCircle },
    { id: 'submissions', label: 'My Submissions', icon: Clock }
  ];

  const activeNavItems = role === 'public' ? publicNav : role === 'analyst' ? analystNav : responderNav;

  return (
    <aside
      className="app-sidebar"
      style={{
        width: 'var(--sidebar-width)',
        backgroundColor: 'var(--color-bg-surface)',
        borderRight: '1px solid var(--color-border)',
        display: 'flex',
        flexDirection: 'column',
        padding: 'var(--space-4) var(--space-3)',
        gap: 'var(--space-4)',
        minHeight: 'calc(100vh - var(--header-height))',
        transition: 'background-color var(--transition-normal), border-color var(--transition-normal)'
      }}
      aria-label="Workspace navigation"
    >
      {/* Role Preview Switcher Section */}
      <div>
        <div
          style={{
            fontSize: 'var(--font-size-2xs)',
            fontWeight: 'var(--font-weight-black)',
            color: 'var(--color-text-muted)',
            textTransform: 'uppercase',
            letterSpacing: '0.1em',
            padding: '0 var(--space-2) var(--space-2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <span>Workspace Role</span>
          <span style={{ fontSize: '9px', color: 'var(--color-accent-primary)', fontWeight: 'bold' }}>DEMO</span>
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
                  padding: '7px var(--space-2)',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: isActive ? 'var(--color-bg-surface-elevated)' : 'transparent',
                  color: isActive ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                  fontWeight: isActive ? 'var(--font-weight-bold)' : 'var(--font-weight-medium)',
                  boxShadow: isActive ? 'var(--shadow-sm)' : 'none',
                  border: isActive ? '1px solid var(--color-border)' : '1px solid transparent',
                  transition: 'all var(--transition-fast)',
                  textAlign: 'left',
                  fontSize: 'var(--font-size-xs)'
                }}
                aria-pressed={isActive}
              >
                <div
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: isActive ? 'var(--color-accent-primary-subtle)' : 'var(--color-bg-surface)',
                    color: isActive ? 'var(--color-accent-primary)' : 'var(--color-text-muted)',
                    display: 'grid',
                    placeItems: 'center',
                    border: isActive ? '1px solid var(--color-accent-primary-border)' : '1px solid transparent'
                  }}
                >
                  <Icon size={13} />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ lineHeight: 1.2 }}>{ROLE_CONFIGS[r].label}</div>
                </div>
                {isActive && <ChevronRight size={12} style={{ color: 'var(--color-accent-primary)' }} />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Role Navigation Links */}
      <nav style={{ display: 'flex', flexDirection: 'column', gap: '3px', flex: 1 }}>
        <div
          style={{
            fontSize: 'var(--font-size-2xs)',
            fontWeight: 'var(--font-weight-black)',
            color: 'var(--color-text-muted)',
            textTransform: 'uppercase',
            letterSpacing: '0.1em',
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
                justifyContent: 'space-between',
                padding: '9px var(--space-3)',
                borderRadius: 'var(--radius-md)',
                backgroundColor: isActive ? 'var(--color-accent-primary-subtle)' : 'transparent',
                color: isActive ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                fontWeight: isActive ? 'var(--font-weight-bold)' : 'var(--font-weight-medium)',
                fontSize: 'var(--font-size-sm)',
                textAlign: 'left',
                borderLeft: isActive ? '3px solid var(--color-accent-primary)' : '3px solid transparent',
                transition: 'all var(--transition-fast)'
              }}
              aria-current={isActive ? 'page' : undefined}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                <Icon size={16} style={{ color: isActive ? 'var(--color-accent-primary)' : 'var(--color-text-muted)' }} />
                <span>{item.label}</span>
              </div>
              {item.badge && (
                <span
                  style={{
                    fontSize: '10px',
                    padding: '1px 6px',
                    borderRadius: 'var(--radius-full)',
                    backgroundColor: isActive ? 'var(--color-accent-primary)' : 'var(--color-bg-surface-muted)',
                    color: isActive ? '#070d17' : 'var(--color-text-muted)',
                    fontWeight: 'bold'
                  }}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Operational Disclaimer Note */}
      <div
        style={{
          border: '1px solid var(--color-border)',
          backgroundColor: 'var(--color-bg-surface-subtle)',
          borderRadius: 'var(--radius-md)',
          padding: 'var(--space-3)',
          fontSize: 'var(--font-size-xs)',
          color: 'var(--color-text-secondary)',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-text-primary)' }}>
          <ShieldAlert size={14} style={{ color: 'var(--color-accent-primary)' }} />
          <span>Information Trust System</span>
        </div>
        <div style={{ fontSize: '11px', lineHeight: 1.4, color: 'var(--color-text-muted)' }}>
          Synthesizes evidence age, version discrepancies, and missing observations. Not an operational dispatch engine.
        </div>
      </div>
    </aside>
  );
};
