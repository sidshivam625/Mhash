import React from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { MetricCard } from '../../components/ui/MetricCard';
import { StatusBadge } from '../../components/ui/StatusBadge';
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
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div>
          <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-accent-blue)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            General User Workspace · Situation Awareness
          </div>
          <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '4px' }}>
            {selectedIncident?.title || 'Disaster Situation Overview'}
          </h1>
          <p style={{ color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '780px' }}>
            A plain-language view of reported conditions, information age, and unresolved questions. For life-safety instructions, always follow authoritative emergency broadcast directives.
          </p>
        </div>

        <button
          className={`btn ${isFollowed ? 'btn-primary' : ''}`}
          onClick={handleFollowToggle}
          aria-label={isFollowed ? 'Following this incident' : 'Follow this incident for local preview'}
        >
          {isFollowed ? <Check size={16} /> : <BookmarkPlus size={16} />}
          <span>{isFollowed ? 'Following Incident (Demo)' : 'Follow Incident'}</span>
        </button>
      </div>

      {/* Safety Notice */}
      <div
        style={{
          padding: 'var(--space-3) var(--space-4)',
          backgroundColor: '#fffbeb',
          border: '1px solid #fde68a',
          borderRadius: 'var(--radius-md)',
          color: '#92400e',
          fontSize: 'var(--font-size-sm)',
          display: 'flex',
          gap: 'var(--space-3)',
          alignItems: 'flex-start'
        }}
      >
        <span style={{ fontSize: '18px', lineHeight: 1 }}>ⓘ</span>
        <div>
          <strong>Illustrative disaster intelligence mockup — not an active warning feed.</strong>
          <div>
            This interface displays synthetic evidence to demonstrate information trust principles. It does not replace official emergency directives or predict disaster progression.
          </div>
        </div>
      </div>

      {/* Metric Cards Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-4)' }}>
        <MetricCard
          label="Authoritative Updates"
          value="04"
          subtext="Illustrative agency records"
          icon={FileText}
          accentColor="#1d6fa5"
        />
        <MetricCard
          label="Needs Reconfirmation"
          value="06"
          subtext="Ageing or condition-affected"
          icon={Clock}
          accentColor="#a9670a"
          iconBgColor="#fff4dc"
        />
        <MetricCard
          label="Unresolved Conflicts"
          value="02"
          subtext="Contradictory claim chains"
          icon={AlertTriangle}
          accentColor="#ba3f48"
          iconBgColor="#ffeaeb"
        />
        <MetricCard
          label="Monitored Facilities"
          value="08"
          subtext="Shelters & key infrastructure"
          icon={ShieldCheck}
          accentColor="#14766f"
          iconBgColor="#e6f7f3"
        />
      </div>

      {/* Main Grid: Map & Priority Attention */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(320px, 1fr)', gap: 'var(--space-5)' }}>
        {/* Situation Map Card */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Situation Map</h2>
              <p className="card-subtitle">Illustrative spatial view · select a location to inspect reported status</p>
            </div>
            <button className="btn btn-sm" onClick={() => onNavigateView('areas')}>
              <span>Area Status</span>
              <ArrowUpRight size={14} />
            </button>
          </div>
          <div className="card-body">
            <IllustrativeMapPanel onSelectPoint={() => onNavigateView('areas')} />
          </div>
        </div>

        {/* What Needs Attention Card */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">What Needs Attention</h2>
              <p className="card-subtitle">Evaluated evidence status, not ground-truth prediction</p>
            </div>
            <span style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'bold', color: '#a9670a' }}>3 Priorities</span>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {/* Priority 1 */}
            <div
              onClick={() => onOpenEvidence('ev-road-01')}
              style={{
                padding: 'var(--space-3)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                transition: 'background-color var(--transition-fast)'
              }}
              className="hover-subtle"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 'var(--font-weight-bold)', fontSize: 'var(--font-size-sm)' }}>Route R-12 Passability</span>
                <StatusBadge status="ageing" label="Needs Reconfirmation" size="sm" />
              </div>
              <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                Reported open prior to 10:20 water surge; requires fresh verification.
              </p>
              <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>Observed 10:00 UTC · 45 min old</span>
            </div>

            {/* Priority 2 */}
            <div
              onClick={() => onOpenEvidence('ev-warning-03')}
              style={{
                padding: 'var(--space-3)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 'var(--font-weight-bold)', fontSize: 'var(--font-size-sm)' }}>Warning W-04 Version</span>
                <StatusBadge status="contested" label="Version Question" size="sm" />
              </div>
              <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                Multiple bulletin revision IDs detected without explicit revocation note.
              </p>
              <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>Received 10:21 UTC</span>
            </div>

            {/* Priority 3 */}
            <div
              onClick={() => onOpenEvidence('ev-shelter-02')}
              style={{
                padding: 'var(--space-3)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 'var(--font-weight-bold)', fontSize: 'var(--font-size-sm)' }}>Shelter S-02 Capacity</span>
                <StatusBadge status="supported" label="18 Spaces" size="sm" />
              </div>
              <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                Recent headcount verified by site staff. Capacity near limit.
              </p>
              <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>Observed 10:24 UTC</span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Grid: Recent Updates Timeline & Status Guide */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(300px, 0.8fr)', gap: 'var(--space-5)' }}>
        {/* Timeline */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Recent Official Updates</h2>
              <p className="card-subtitle">Source and timestamp transparency for verification</p>
            </div>
            <button className="btn btn-sm" onClick={() => onNavigateView('updates')}>
              <span>View All</span>
              <ArrowUpRight size={14} />
            </button>
          </div>
          <div className="card-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
                <div style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#ba3f48', marginTop: '5px' }} />
                <div>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>10:32 UTC · National Met Agency</div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)' }}>Newer bulletin revision recorded</div>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                    Analyst verification in progress. Follow official broadcast for mandatory evacuation notices.
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
                <div style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#a9670a', marginTop: '5px' }} />
                <div>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>10:20 UTC · Coastal Highway Inspection</div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)' }}>Water surge event triggers route reassessment</div>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                    Route R-12 earlier passability report marked for reconfirmation.
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
                <div style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#14766f', marginTop: '5px' }} />
                <div>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>10:04 UTC · Municipal Emergency Center</div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)' }}>Shelter S-02 intake opened</div>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                    Capacity counts logging enabled.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* How to Read Statuses */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">How to Read These Statuses</h2>
              <p className="card-subtitle">Information trust vs. physical hazard severity</p>
            </div>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start' }}>
              <StatusBadge status="supported" size="sm" />
              <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                Recent evidence directly supports the stated observation.
              </div>
            </div>

            <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start' }}>
              <StatusBadge status="ageing" size="sm" />
              <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                Observation is either aged or preceded a subsequent condition change. It is not proven false.
              </div>
            </div>

            <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start' }}>
              <StatusBadge status="contested" size="sm" />
              <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                Multiple credible claims or version references disagree. Requires analyst verification.
              </div>
            </div>

            <div
              style={{
                marginTop: 'var(--space-2)',
                padding: 'var(--space-3)',
                backgroundColor: 'var(--color-bg-surface-subtle)',
                borderRadius: 'var(--radius-md)',
                fontSize: '11px',
                color: 'var(--color-text-muted)'
              }}
            >
              <strong>Important note:</strong> These labels describe evidence validity. A route marked "Needs reconfirmation" may still be unsafe. Always prioritize life safety.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
