import React from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { BookmarkCheck, Info, ExternalLink } from 'lucide-react';

interface FollowedIncidentsPageProps {
  onNavigateView: (view: string) => void;
  showToast: (msg: string) => void;
}

export const FollowedIncidentsPage: React.FC<FollowedIncidentsPageProps> = ({ onNavigateView, showToast }) => {
  const { incidents, followedIncidentIds, toggleFollowIncident, setSelectedIncidentId } = useIncident();

  const followedList = incidents.filter((i) => followedIncidentIds.includes(i.id));

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      <div>
        <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-accent-blue)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
          General User Workspace · Watchlist Preview
        </div>
        <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '4px' }}>Followed Incidents (Local Demo)</h1>
        <p style={{ color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '780px' }}>
          Monitor events in your local preview watchlist. Demonstrates user watchlist capability prior to production authenticated notification integration.
        </p>
      </div>

      <div
        style={{
          padding: 'var(--space-3) var(--space-4)',
          backgroundColor: '#eff6ff',
          border: '1px solid #bfdbfe',
          borderRadius: 'var(--radius-md)',
          color: '#1e40af',
          fontSize: 'var(--font-size-sm)',
          display: 'flex',
          gap: 'var(--space-3)',
          alignItems: 'center'
        }}
      >
        <Info size={18} style={{ flexShrink: 0 }} />
        <div>
          <strong>Local Session Only:</strong> Watchlist preferences are held in client state. Push notifications and SMS alerts require future backend subscription endpoints.
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {followedList.map((inc) => (
          <div
            key={inc.id}
            className="card"
            style={{ padding: 'var(--space-5)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-4)' }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <span style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'bold', textTransform: 'uppercase', color: 'var(--color-accent-blue)', letterSpacing: '0.05em' }}>
                  {inc.hazardType}
                </span>
                <span>·</span>
                <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>
                  {inc.region}
                </span>
              </div>
              <h2 style={{ fontSize: 'var(--font-size-md)', marginTop: '4px' }}>{inc.title}</h2>
              <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '680px' }}>
                {inc.summary}
              </p>
            </div>

            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <button
                className="btn btn-primary"
                onClick={() => {
                  setSelectedIncidentId(inc.id);
                  onNavigateView('overview');
                  showToast(`Switched active context to ${inc.title}`);
                }}
              >
                <span>View Situation Overview</span>
                <ExternalLink size={14} />
              </button>

              <button
                className="btn"
                onClick={() => {
                  toggleFollowIncident(inc.id);
                  showToast(`Unfollowed "${inc.title}" from local preview.`);
                }}
              >
                Unfollow
              </button>
            </div>
          </div>
        ))}

        {followedList.length === 0 && (
          <div className="card" style={{ padding: 'var(--space-8)', textAlign: 'center', color: 'var(--color-text-muted)' }}>
            <BookmarkCheck size={36} style={{ margin: '0 auto var(--space-2)', color: 'var(--color-text-muted)' }} />
            <h3>No incidents followed</h3>
            <p style={{ fontSize: 'var(--font-size-sm)', marginTop: '4px' }}>
              Return to the Situation Overview and select "Follow Incident" to test this view.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
