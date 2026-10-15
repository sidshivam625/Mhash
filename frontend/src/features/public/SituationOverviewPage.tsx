import React from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { MetricCard } from '../../components/ui/MetricCard';
import { IllustrativeMapPanel } from '../../components/evidence/IllustrativeMapPanel';
import { FileText, Clock, AlertTriangle, ShieldCheck, BookmarkPlus, Check, ArrowUpRight } from 'lucide-react';

interface SituationOverviewPageProps {
  onNavigateView: (view: string) => void;
  onOpenEvidence: (evidenceId: string) => void;
  showToast: (msg: string) => void;
}

export const SituationOverviewPage: React.FC<SituationOverviewPageProps> = ({
  onNavigateView,
  onOpenEvidence,
  showToast
}) => {
  const { selectedIncident, followedIncidentIds, toggleFollowIncident } = useIncident();
  const isFollowed = selectedIncident ? followedIncidentIds.includes(selectedIncident.id) : false;

  const handleFollowToggle = () => {
    if (!selectedIncident) return;
    const nowFollowed = toggleFollowIncident(selectedIncident.id);
    showToast(
      nowFollowed
        ? `Added "${selectedIncident.title}" to local watchlist preview. (No remote notification server connected)`
        : `Removed from local watchlist preview.`
    );
  };

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      {/* Top Incident Command Banner */}
      <div
        className="card"
        style={{
          padding: 'var(--space-4) var(--space-5)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 'var(--space-3)',
          borderLeft: '4px solid var(--color-accent-primary)'
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <span style={{ fontSize: 'var(--font-size-2xs)', fontWeight: 'var(--font-weight-black)', textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--color-accent-primary)' }}>
              PUBLIC DISASTER INTELLIGENCE · SITUATIONAL AWARENESS
            </span>
            <span style={{ color: 'var(--color-text-muted)' }}>·</span>
            <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>
              {selectedIncident?.region || 'Coastal Sector A & East District'}
            </span>
          </div>
          <h1 style={{ fontSize: 'var(--font-size-xl)', marginTop: '2px', color: 'var(--color-text-primary)' }}>
            {selectedIncident?.title || 'Coastal Sector Inundation & Access Intelligence'}
          </h1>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--font-size-sm)', marginTop: '2px', maxWidth: '840px' }}>
            {selectedIncident?.summary || 'Multi-agency response tracking road accessibility, shelter capacities, and warning version consistency.'}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
          <button
            className={`btn ${isFollowed ? 'btn-primary' : ''}`}
            onClick={handleFollowToggle}
            aria-label={isFollowed ? 'Following this incident' : 'Follow this incident for local preview'}
          >
            {isFollowed ? <Check size={16} /> : <BookmarkPlus size={16} />}
            <span>{isFollowed ? 'Following Incident' : 'Follow Incident'}</span>
          </button>
        </div>
      </div>

      {/* Metric Cards Row with Clear Illustrative Demo Labelling */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '11px', fontWeight: '600', color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Operational Indicator Preview
          </span>
          <span style={{ fontSize: '10px', color: 'var(--color-text-muted)', padding: '1px 6px', backgroundColor: 'var(--color-bg-surface-elevated)', borderRadius: 'var(--radius-xs)', border: '1px solid var(--color-border)' }}>
            Illustrative Demo Sample
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 'var(--space-3)' }}>
          <MetricCard
            label="Active Advisories"
            value="04"
            subtext="Illustrative agency bulletins (demo)"
            icon={FileText}
            accentColor="#0284c7"
            iconBgColor="rgba(2, 132, 199, 0.12)"
          />
          <MetricCard
            label="Needs Reconfirmation"
            value="06"
            subtext="Pre-surge observations (demo sample)"
            icon={Clock}
            accentColor="#f59e0b"
            iconBgColor="rgba(245, 158, 11, 0.12)"
          />
          <MetricCard
            label="Unresolved Conflicts"
            value="02"
            subtext="Contested version claims (demo sample)"
            icon={AlertTriangle}
            accentColor="#ef4444"
            iconBgColor="rgba(239, 68, 68, 0.14)"
          />
          <MetricCard
            label="Available Shelters"
            value="47"
            subtext="Sample intake capacity (demo)"
            icon={ShieldCheck}
            accentColor="#10b981"
            iconBgColor="rgba(16, 185, 129, 0.12)"
          />
        </div>
        <div style={{ fontSize: '10px', color: 'var(--color-text-muted)', marginTop: '1px' }}>
          * Illustrative demo metrics. Live automated totals require connected agency bulletin and shelter occupancy telemetry feeds.
        </div>
      </div>

      {/* Main Map-First Layout (Responsive situation-grid) */}
      <div className="situation-grid" style={{ display: 'grid', gap: 'var(--space-5)' }}>
        {/* Map Command Card */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header">
            <div>
              <h2 className="card-title">Geospatial Situation Map</h2>
              <p className="card-subtitle">Tactical spatial overview of reported hazards, shelters, and access routes</p>
            </div>
            <button className="btn btn-sm" onClick={() => onNavigateView('areas')}>
              <span>Full Area Index</span>
              <ArrowUpRight size={13} />
            </button>
          </div>
          <div className="card-body" style={{ flex: 1, padding: 'var(--space-4)' }}>
            <IllustrativeMapPanel onSelectFeature={(id) => onOpenEvidence(id)} height="420px" />
          </div>
        </div>

        {/* Critical Updates & Alerts Panel (Inspired by Reference A Right Panel) */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header">
            <div>
              <h2 className="card-title">Critical Updates & Alerts</h2>
              <p className="card-subtitle">Verified status and items requiring operational reconfirmation</p>
            </div>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 'bold',
                padding: '2px 8px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: 'var(--status-contested-bg)',
                color: 'var(--status-contested-text)',
                border: '1px solid var(--status-contested-border)'
              }}
            >
              3 Critical
            </span>
          </div>

          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', flex: 1 }}>
            {/* Card 1: Dam/Water Clearance Critical */}
            <div
              onClick={() => onOpenEvidence('ev-bridge-04')}
              style={{
                padding: 'var(--space-3)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--status-contested-border)',
                backgroundColor: 'var(--status-contested-bg)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                transition: 'transform var(--transition-fast)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)', color: 'var(--status-contested-text)' }}>
                  Causeway Bridge B-04 Submerged
                </span>
                <span style={{ fontSize: '10px', fontWeight: 'bold', textTransform: 'uppercase', padding: '1px 6px', borderRadius: '4px', backgroundColor: '#ef4444', color: '#ffffff' }}>
                  CRITICAL
                </span>
              </div>
              <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                Water level exceeded deck by +0.35m. Causeway closed to civilian transit.
              </p>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                <span>Telemetry ST-99 · 10:28 UTC</span>
                <span style={{ color: 'var(--color-accent-blue)', fontWeight: 'bold' }}>Inspect Details →</span>
              </div>
            </div>

            {/* Card 2: Road Access Stale Warning */}
            <div
              onClick={() => onOpenEvidence('ev-road-01')}
              style={{
                padding: 'var(--space-3)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--status-ageing-border)',
                backgroundColor: 'var(--status-ageing-bg)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)', color: 'var(--status-ageing-text)' }}>
                  Route R-12 Needs Reconfirmation
                </span>
                <span style={{ fontSize: '10px', fontWeight: 'bold', textTransform: 'uppercase', padding: '1px 6px', borderRadius: '4px', backgroundColor: '#f59e0b', color: '#ffffff' }}>
                  WARNING
                </span>
              </div>
              <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                Last passability inspection (10:00 UTC) preceded 10:20 water surge event.
              </p>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                <span>Transport Authority · 44 min old</span>
                <span style={{ color: 'var(--color-accent-blue)', fontWeight: 'bold' }}>Inspect Details →</span>
              </div>
            </div>

            {/* Card 3: Active Shelter Supported Info */}
            <div
              onClick={() => onOpenEvidence('ev-shelter-02')}
              style={{
                padding: 'var(--space-3)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--status-supported-border)',
                backgroundColor: 'var(--status-supported-bg)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)', color: 'var(--status-supported-text)' }}>
                  Shelter S-02 Civic Intake Open
                </span>
                <span style={{ fontSize: '10px', fontWeight: 'bold', textTransform: 'uppercase', padding: '1px 6px', borderRadius: '4px', backgroundColor: '#10b981', color: '#ffffff' }}>
                  INFO
                </span>
              </div>
              <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                18 spaces remaining. Direct count verified by shelter site coordinator.
              </p>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                <span>Facility Log S-018 · 10:24 UTC</span>
                <span style={{ color: 'var(--color-accent-blue)', fontWeight: 'bold' }}>Inspect Details →</span>
              </div>
            </div>

            {/* Status Guide Footer */}
            <div
              style={{
                marginTop: 'auto',
                padding: 'var(--space-3)',
                backgroundColor: 'var(--color-bg-surface-subtle)',
                borderRadius: 'var(--radius-md)',
                fontSize: '11px',
                color: 'var(--color-text-muted)'
              }}
            >
              <strong>Status Clarity:</strong> Labels explain information validity and observation age. They do not replace statutory evacuation orders.
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Timeline Preview Card */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Recent Authoritative Bulletins & Sequence</h2>
            <p className="card-subtitle">Chronological record of reported conditions and lifecycle adjustments</p>
          </div>
          <button className="btn btn-sm" onClick={() => onNavigateView('updates')}>
            <span>View All Records</span>
            <ArrowUpRight size={13} />
          </button>
        </div>
        <div className="card-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 'var(--space-3)' }}>
            <div style={{ padding: 'var(--space-3)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>10:32 UTC · Version Update</div>
              <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)' }}>Warning W-04 Version Discrepancy</div>
              <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                Newer bulletin reference linked without explicit revocation. Under analyst review.
              </p>
            </div>

            <div style={{ padding: 'var(--space-3)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>10:20 UTC · Condition Change</div>
              <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)' }}>Route R-12 Marked for Reconfirmation</div>
              <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                Water surge event logged at 10:20 UTC. Pre-surge observation requires verification.
              </p>
            </div>

            <div style={{ padding: 'var(--space-3)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>10:04 UTC · Shelter Ingestion</div>
              <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)' }}>Shelter Capacity Refreshed</div>
              <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                18 spaces confirmed. Does not verify passability of external access roads.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
