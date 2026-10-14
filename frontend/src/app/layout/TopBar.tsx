import React from 'react';
import { useDemoRole } from '../access/DemoRoleContext';
import { useIncident } from '../context/IncidentContext';
import { useTheme } from '../context/ThemeContext';
import { Shield, Activity, Sun, Moon, Laptop, CloudRain } from 'lucide-react';
import { ROLE_CONFIGS } from '../../types/role';

export const TopBar: React.FC = () => {
  const { role } = useDemoRole();
  const { incidents, selectedIncidentId, setSelectedIncidentId, selectedIncident } = useIncident();
    const roleConfig = ROLE_CONFIGS[role];
    const { mode, resolvedTheme, setMode } = useTheme();

  return (
    <header
      style={{
        height: 'var(--header-height)',
        backgroundColor: 'var(--color-bg-surface)',
        color: 'var(--color-text-primary)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 var(--space-5)',
        gap: 'var(--space-4)',
        position: 'sticky',
        top: 0,
        zIndex: 50,
        boxShadow: 'var(--shadow-sm)',
        borderBottom: '1px solid var(--color-border)',
        transition: 'background-color var(--transition-normal), border-color var(--transition-normal)'
      }}
    >
      {/* Brand & System Status */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', minWidth: '240px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: 'var(--radius-md)',
              background: 'linear-gradient(135deg, #0f766e, #0284c7)',
              display: 'grid',
              placeItems: 'center',
              color: '#ffffff',
              boxShadow: '0 2px 10px rgba(0, 229, 201, 0.3)'
            }}
            aria-hidden="true"
          >
            <Shield size={22} />
          </div>
          <div>
            <div style={{ fontSize: 'var(--font-size-md)', fontWeight: 'var(--font-weight-black)', letterSpacing: '0.08em', color: 'var(--color-text-primary)' }}>
              SIGNAL
            </div>
            <div style={{ fontSize: 'var(--font-size-2xs)', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.12em' }}>
              Disaster Trust Center
            </div>
          </div>
        </div>

        {/* Live Operational Status Pill */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '3px 10px',
            borderRadius: 'var(--radius-full)',
            backgroundColor: 'var(--status-supported-bg)',
            border: '1px solid var(--status-supported-border)',
            color: 'var(--status-supported-text)',
            fontSize: 'var(--font-size-xs)',
            fontWeight: 'var(--font-weight-bold)',
            whiteSpace: 'nowrap'
          }}
        >
          <span
            style={{
              width: '7px',
              height: '7px',
              borderRadius: '50%',
              backgroundColor: 'currentColor'
            }}
            className="radar-ping"
          />
          <span>OPERATIONAL</span>
        </div>
      </div>

      {/* Center Context & Incident Selector & Weather/Telemetry Bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flex: 1, justifyContent: 'center', maxWidth: '780px' }}>
        {/* Incident Select Dropdown */}
        <div style={{ position: 'relative', width: '100%', maxWidth: '380px' }}>
          <select
            value={selectedIncidentId}
            onChange={(e) => setSelectedIncidentId(e.target.value)}
            style={{
              backgroundColor: 'var(--color-bg-surface-elevated)',
              color: 'var(--color-text-primary)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              padding: '7px var(--space-3)',
              fontSize: 'var(--font-size-sm)',
              fontWeight: 'var(--font-weight-semibold)',
              cursor: 'pointer',
              width: '100%',
              outline: 'none',
              boxShadow: 'var(--shadow-xs)'
            }}
            aria-label="Select disaster incident context"
          >
            {incidents.map((inc) => (
              <option key={inc.id} value={inc.id}>
                {inc.title} ({inc.hazardType})
              </option>
            ))}
          </select>
        </div>

        {/* Inundation / Weather Telemetry Pill with dynamic Incident context */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '5px 10px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-bg-surface-subtle)',
            border: '1px solid var(--color-border)',
            fontSize: 'var(--font-size-xs)',
            color: 'var(--color-text-secondary)',
            whiteSpace: 'nowrap'
          }}
        >
          <CloudRain size={13} style={{ color: 'var(--color-accent-blue)' }} />
          <span>{selectedIncident ? `${selectedIncident.region} · ${selectedIncident.hazardType}` : 'Active Incident Monitor'}</span>
        </div>

        {/* Mock Fixture Notice Badge */}
        <span
          style={{
            backgroundColor: 'var(--status-ageing-bg)',
            border: '1px solid var(--status-ageing-border)',
            color: 'var(--status-ageing-text)',
            borderRadius: 'var(--radius-full)',
            padding: '3px 8px',
            fontSize: 'var(--font-size-2xs)',
            fontWeight: 'var(--font-weight-black)',
            whiteSpace: 'nowrap',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px'
          }}
        >
          <Activity size={11} />
          <span>MOCK FIXTURE</span>
        </span>
      </div>

      {/* Right User, Theme Switcher & Active Role */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
        {/* 3-Mode Theme Selector: Light, Dark, System */}
        <div
          style={{
            display: 'flex',
            backgroundColor: 'var(--color-bg-surface-subtle)',
            borderRadius: 'var(--radius-full)',
            border: '1px solid var(--color-border)',
            padding: '2px',
            gap: '2px'
          }}
          role="group"
          aria-label="Theme mode switcher"
        >
          <button
            onClick={() => setMode('light')}
            style={{
              padding: '4px 8px',
              borderRadius: 'var(--radius-full)',
              backgroundColor: mode === 'light' ? 'var(--color-bg-surface-elevated)' : 'transparent',
              color: mode === 'light' ? 'var(--color-text-primary)' : 'var(--color-text-muted)',
              boxShadow: mode === 'light' ? 'var(--shadow-xs)' : 'none',
              border: mode === 'light' ? '1px solid var(--color-border)' : '1px solid transparent',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '11px',
              fontWeight: mode === 'light' ? 'bold' : 'normal',
              cursor: 'pointer'
            }}
            title="Light Mode"
            aria-pressed={mode === 'light'}
          >
            <Sun size={12} style={{ color: '#f59e0b' }} />
            <span>Light</span>
          </button>
          <button
            onClick={() => setMode('dark')}
            style={{
              padding: '4px 8px',
              borderRadius: 'var(--radius-full)',
              backgroundColor: mode === 'dark' ? 'var(--color-bg-surface-elevated)' : 'transparent',
              color: mode === 'dark' ? 'var(--color-text-primary)' : 'var(--color-text-muted)',
              boxShadow: mode === 'dark' ? 'var(--shadow-xs)' : 'none',
              border: mode === 'dark' ? '1px solid var(--color-border)' : '1px solid transparent',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '11px',
              fontWeight: mode === 'dark' ? 'bold' : 'normal',
              cursor: 'pointer'
            }}
            title="Dark Mode"
            aria-pressed={mode === 'dark'}
          >
            <Moon size={12} style={{ color: '#38bdf8' }} />
            <span>Dark</span>
          </button>
          <button
            onClick={() => setMode('system')}
            style={{
              padding: '4px 8px',
              borderRadius: 'var(--radius-full)',
              backgroundColor: mode === 'system' ? 'var(--color-bg-surface-elevated)' : 'transparent',
              color: mode === 'system' ? 'var(--color-text-primary)' : 'var(--color-text-muted)',
              boxShadow: mode === 'system' ? 'var(--shadow-xs)' : 'none',
              border: mode === 'system' ? '1px solid var(--color-border)' : '1px solid transparent',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '11px',
              fontWeight: mode === 'system' ? 'bold' : 'normal',
              cursor: 'pointer'
            }}
            title={`System preference (currently ${resolvedTheme})`}
            aria-pressed={mode === 'system'}
          >
            <Laptop size={12} />
            <span>Auto</span>
          </button>
        </div>

        {/* Role Avatar & Label */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-2)',
            padding: '4px 8px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-bg-surface-subtle)',
            border: '1px solid var(--color-border)'
          }}
        >
          <div
            style={{
              width: '28px',
              height: '28px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--color-accent-primary-subtle)',
              color: 'var(--color-accent-primary)',
              border: '1px solid var(--color-accent-primary-border)',
              display: 'grid',
              placeItems: 'center',
              fontWeight: 'var(--font-weight-black)',
              fontSize: 'var(--font-size-xs)'
            }}
          >
            {roleConfig.badge}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-text-primary)', lineHeight: 1.1 }}>
              {roleConfig.label}
            </span>
            <span style={{ fontSize: '9px', color: 'var(--color-text-muted)' }}>
              Demo Preview
            </span>
          </div>
        </div>
      </div>
    </header>
  );
};
