import React from 'react';
import { useDemoRole } from '../access/DemoRoleContext';
import { useIncident } from '../context/IncidentContext';
import { Shield, Radio, Activity } from 'lucide-react';
import { ROLE_CONFIGS } from '../../types/role';

export const TopBar: React.FC = () => {
  const { role } = useDemoRole();
  const { incidents, selectedIncidentId, setSelectedIncidentId } = useIncident();
  const roleConfig = ROLE_CONFIGS[role];

  return (
    <header
      style={{
        height: 'var(--header-height)',
        backgroundColor: 'var(--color-navy-900)',
        color: '#ffffff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 var(--space-6)',
        gap: 'var(--space-4)',
        position: 'sticky',
        top: 0,
        zIndex: 50,
        boxShadow: 'var(--shadow-md)',
        borderBottom: '1px solid var(--color-navy-800)'
      }}
    >
      {/* Brand Identity */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: '220px' }}>
        <div
          style={{
            width: '36px',
            height: '36px',
            borderRadius: 'var(--radius-md)',
            background: 'linear-gradient(135deg, #14766f, #1d6fa5)',
            display: 'grid',
            placeItems: 'center',
            color: '#ffffff',
            boxShadow: '0 2px 8px rgba(20, 118, 111, 0.4)'
          }}
          aria-hidden="true"
        >
          <Shield size={20} />
        </div>
        <div>
          <div style={{ fontSize: 'var(--font-size-md)', fontWeight: 'var(--font-weight-black)', letterSpacing: '0.06em' }}>
            SIGNAL
          </div>
          <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-inverse-muted)', textTransform: 'uppercase', letterSpacing: '0.12em' }}>
            Disaster Trust System
          </div>
        </div>
      </div>

      {/* Center Context & Incident Selector */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flex: 1, justifyContent: 'center', maxWidth: '640px' }}>
        <select
          value={selectedIncidentId}
          onChange={(e) => setSelectedIncidentId(e.target.value)}
          style={{
            backgroundColor: 'var(--color-navy-800)',
            color: '#ffffff',
            border: '1px solid var(--color-navy-700)',
            borderRadius: 'var(--radius-md)',
            padding: '8px var(--space-3)',
            fontSize: 'var(--font-size-sm)',
            fontWeight: 'var(--font-weight-medium)',
            cursor: 'pointer',
            maxWidth: '420px',
            width: '100%',
            outline: 'none'
          }}
          aria-label="Select disaster incident context"
        >
          {incidents.map((inc) => (
            <option key={inc.id} value={inc.id}>
              {inc.title} ({inc.hazardType})
            </option>
          ))}
        </select>

        <span
          style={{
            backgroundColor: '#451a03',
            border: '1px solid #78350f',
            color: '#fef3c7',
            borderRadius: 'var(--radius-full)',
            padding: '4px 10px',
            fontSize: 'var(--font-size-xs)',
            fontWeight: 'var(--font-weight-bold)',
            whiteSpace: 'nowrap',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px'
          }}
        >
          <Activity size={12} />
          <span>MOCK FIXTURE</span>
        </span>
      </div>

      {/* Right User & Live Status */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: 'var(--font-size-xs)', color: 'var(--color-text-inverse-muted)' }}>
          <Radio size={14} style={{ color: 'var(--color-accent-teal)' }} />
          <span>Local Simulation</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <div
            style={{
              width: '34px',
              height: '34px',
              borderRadius: 'var(--radius-full)',
              backgroundColor: 'var(--color-navy-700)',
              color: '#ffffff',
              display: 'grid',
              placeItems: 'center',
              fontWeight: 'var(--font-weight-bold)',
              fontSize: 'var(--font-size-xs)',
              border: '2px solid var(--color-navy-600)'
            }}
            title={`Active role preview: ${roleConfig.label}`}
          >
            {roleConfig.badge}
          </div>
          <div style={{ display: 'none', flexDirection: 'column' }}>
            <span style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)' }}>{roleConfig.label}</span>
          </div>
        </div>
      </div>
    </header>
  );
};
