import React, { useState, useEffect } from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { observationService } from '../../services/observationService';
import { ObservationSubmission } from '../../types/observation';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { LoadingSkeleton } from '../../components/ui/LoadingSkeleton';
import { PlusCircle } from 'lucide-react';

interface MySubmissionsPageProps {
  onNavigateView: (view: string) => void;
}

export const MySubmissionsPage: React.FC<MySubmissionsPageProps> = ({ onNavigateView }) => {
  const { selectedIncidentId } = useIncident();
  const [submissions, setSubmissions] = useState<ObservationSubmission[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setIsLoading(true);
    observationService.getSubmissions(selectedIncidentId).then((res) => {
      setSubmissions(res.data);
      setIsLoading(false);
    });
  }, [selectedIncidentId]);

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-accent-teal)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            First-Hand Responder Workspace · History
          </div>
          <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '4px' }}>My Submitted Observations</h1>
          <p style={{ color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '780px' }}>
            Track review status for field reports recorded during this browser session.
          </p>
        </div>

        <button className="btn btn-primary" onClick={() => onNavigateView('submit')}>
          <PlusCircle size={16} />
          <span>New Observation</span>
        </button>
      </div>

      {/* Submissions Table Card */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Recorded Field Reports ({submissions.length})</h2>
            <p className="card-subtitle">Local demonstration submissions held in current browser session</p>
          </div>
        </div>
        <div className="table-container">
          {isLoading ? (
            <div style={{ padding: 'var(--space-5)' }}>
              <LoadingSkeleton rows={3} />
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Target Asset & Property</th>
                  <th>Observed Condition</th>
                  <th>Observed Time (UTC)</th>
                  <th>Method</th>
                  <th>Review Status</th>
                  <th>Reviewer Feedback</th>
                </tr>
              </thead>
              <tbody>
                {submissions.map((sub) => (
                  <tr key={sub.id}>
                    <td>
                      <div style={{ fontWeight: 'bold', color: 'var(--color-navy-900)' }}>{sub.asset}</div>
                      <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>{sub.property}</div>
                    </td>
                    <td>
                      <span style={{ fontWeight: '600' }}>{sub.value}</span>
                      {sub.notes && (
                        <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', marginTop: '2px', maxWidth: '280px' }}>
                          "{sub.notes}"
                        </div>
                      )}
                    </td>
                    <td className="mono">{new Date(sub.observedAt).toUTCString().slice(17, 22)}</td>
                    <td style={{ fontSize: 'var(--font-size-xs)' }}>{sub.method}</td>
                    <td>
                      <StatusBadge status={sub.reviewStatus} label="Pending Review" size="sm" />
                    </td>
                    <td style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                      {sub.reviewerNotes || 'Awaiting assignment to analyst.'}
                    </td>
                  </tr>
                ))}
                {submissions.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: 'var(--space-8)', color: 'var(--color-text-muted)' }}>
                      No observations submitted in this session yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Note */}
      <div
        style={{
          padding: 'var(--space-3) var(--space-4)',
          backgroundColor: 'var(--color-bg-surface-subtle)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--color-border)',
          fontSize: 'var(--font-size-xs)',
          color: 'var(--color-text-muted)'
        }}
      >
        <strong>Audit Trail:</strong> In a deployed environment, all submission timestamps, GPS coordinates (if available), and reviewer decisions are logged in an immutable database audit ledger.
      </div>
    </div>
  );
};
