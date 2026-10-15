<<<<<<< HEAD
import { useLocation } from 'react-router-dom';
import { OverviewView } from '@/features/evidence/OverviewView';
import { ObservationForm, type Prefill } from '@/features/report/ObservationForm';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { Notice } from '@/components/ui/Notice';
import { useSentLog } from '@/hooks/useSentLog';
import { useToast } from '@/state/ToastContext';

/** Record what you observed, and when. Works with poor connectivity: save on the device, send later. */
export function SubmitObservationPage() {
  const toast = useToast();
  const { record } = useSentLog();
  const prefill = (useLocation().state ?? undefined) as Prefill | undefined;

  return (
    <OverviewView>
      {overview => (
        <div className="stack stack--lg">
          <PageHeader eyebrow="SUBMIT OBSERVATION" title="Record what you observed."
            subtitle="Keep the time you observed it. The server records separately when it received it." />
          {!overview.channels.includes('responder') && <Notice tone="warn">This incident has no responder channel configured, so observations cannot be sent.</Notice>}
          <Panel>
            <ObservationForm overview={overview} prefill={prefill} allowDraft
              onSent={(receipt, input) => {
                record({ client_id: input.client_id, claim_id: receipt.claim_id ?? null, entity_key: input.entity_key, variable_key: input.variable_key, value: input.value, observed_at: input.observed_at, sent_at: new Date().toISOString() });
                toast.show(receipt.duplicate ? 'That observation was already received.' : 'Received. It is awaiting review.', 'success');
              }} />
          </Panel>
        </div>
      )}
    </OverviewView>
=======
import React, { useState, useEffect } from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { observationService } from '../../services/observationService';
import { VerificationTask } from '../../types/task';
import { ArrowLeft, CheckCircle2, Camera, Save, Trash2 } from 'lucide-react';

interface SubmitObservationPageProps {
  initialTask?: VerificationTask | null;
  onNavigateView: (view: string) => void;
  showToast: (msg: string) => void;
}

const DRAFT_STORAGE_KEY = 'signal_responder_observation_draft';

interface StoredDraft {
  asset: string;
  property: string;
  value: string;
  observedAt: string;
  method: string;
  notes: string;
  confirmed: boolean;
  savedAt: string;
  incidentId: string;
  taskId?: string;
}

export const SubmitObservationPage: React.FC<SubmitObservationPageProps> = ({
  initialTask,
  onNavigateView,
  showToast
}) => {
  const { selectedIncidentId } = useIncident();

  // Form State
  const [asset, setAsset] = useState(initialTask?.asset || 'Route R-12 · Coastal Sector A');
  const [property, setProperty] = useState(initialTask?.property || 'Accessibility');
  const [value, setValue] = useState('Open / passable');
  const [observedAt, setObservedAt] = useState(() => {
    const now = new Date();
    return now.toISOString().slice(0, 16);
  });
  const [method, setMethod] = useState('Direct visual inspection');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);

  // Restore draft on mount if available for this incident
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return;
      const draft: StoredDraft = JSON.parse(raw);
      if (draft && draft.incidentId === selectedIncidentId) {
        if (!initialTask || draft.taskId === initialTask.id) {
          if (draft.asset) setAsset(draft.asset);
          if (draft.property) setProperty(draft.property);
          if (draft.value) setValue(draft.value);
          if (draft.observedAt) setObservedAt(draft.observedAt);
          if (draft.method) setMethod(draft.method);
          if (draft.notes) setNotes(draft.notes);
          if (draft.confirmed !== undefined) setConfirmed(draft.confirmed);
          setDraftSavedAt(draft.savedAt);
          setHasRestoredDraft(true);
          showToast(`Restored observation draft from ${new Date(draft.savedAt).toLocaleTimeString()}`);
        }
      }
    } catch {
      // Storage access may be restricted
    }
  }, [selectedIncidentId, initialTask]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!asset || !property || !value || !observedAt || !method) {
      setFormError('Please complete all required fields (*).');
      return;
    }

    if (!confirmed) {
      setFormError('You must confirm that this observation distinguishes direct inspection from hearsay.');
      return;
    }

    setIsSubmitting(true);

    try {
      await observationService.submitObservation({
        incidentId: selectedIncidentId,
        taskId: initialTask?.id,
        asset,
        property,
        value,
        observedAt: new Date(observedAt).toISOString(),
        method,
        notes: notes.trim(),
        submitterId: 'resp-unit-4',
        submitterRole: 'First-Hand Responder'
      });

      // Clear draft on successful submission
      try {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch {
        // Ignore
      }
      setDraftSavedAt(null);
      setHasRestoredDraft(false);

      showToast('Observation recorded and queued for review. Draft cleared from browser storage.');
      onNavigateView('submissions');
    } catch {
      setFormError('Failed to record observation. Please retry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveDraft = () => {
    try {
      const draft: StoredDraft = {
        asset,
        property,
        value,
        observedAt,
        method,
        notes,
        confirmed,
        savedAt: new Date().toISOString(),
        incidentId: selectedIncidentId,
        taskId: initialTask?.id
      };
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
      const formattedTime = new Date().toLocaleTimeString();
      setDraftSavedAt(draft.savedAt);
      setHasRestoredDraft(true);
      showToast(`Draft saved to local browser storage at ${formattedTime}`);
    } catch {
      showToast('Unable to write draft to browser storage.');
    }
  };

  const handleDiscardDraft = () => {
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
      setDraftSavedAt(null);
      setHasRestoredDraft(false);
      setAsset(initialTask?.asset || 'Route R-12 · Coastal Sector A');
      setProperty(initialTask?.property || 'Accessibility');
      setValue('Open / passable');
      setObservedAt(new Date().toISOString().slice(0, 16));
      setMethod('Direct visual inspection');
      setNotes('');
      setConfirmed(false);
      showToast('Draft discarded from local browser storage.');
    } catch {
      // Ignore
    }
  };

  const isUnableToVerify = value === 'Unable to verify';

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', maxWidth: '900px', margin: '0 auto' }}>
      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-accent-teal)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            First-Hand Responder Workspace · Field Capture
          </div>
          <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '4px' }}>Submit First-Hand Field Observation</h1>
        </div>
        <button className="btn" onClick={() => onNavigateView('field-tasks')}>
          <ArrowLeft size={14} />
          <span>Back to Tasks</span>
        </button>
      </div>

      {/* Draft Restoration & Storage Feedback Banner */}
      {(hasRestoredDraft || draftSavedAt) && (
        <div
          style={{
            padding: 'var(--space-3) var(--space-4)',
            backgroundColor: 'var(--color-bg-surface-elevated)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 'var(--space-2)',
            fontSize: 'var(--font-size-xs)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <span style={{ fontWeight: '600', color: 'var(--color-text-primary)' }}>
              {hasRestoredDraft ? 'Saved Draft Restored' : 'Draft Saved'}
            </span>
            <span style={{ color: 'var(--color-text-muted)' }}>
              (Stored locally in browser: {draftSavedAt ? new Date(draftSavedAt).toLocaleTimeString() : 'current session'})
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleDiscardDraft}
            style={{ fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px' }}
          >
            <Trash2 size={12} />
            <span>Discard Saved Draft</span>
          </button>
        </div>
      )}

      {initialTask && (
        <div style={{ padding: 'var(--space-3) var(--space-4)', backgroundColor: 'var(--status-supported-bg)', border: '1px solid var(--status-supported-border)', borderRadius: 'var(--radius-md)', fontSize: 'var(--font-size-xs)', color: 'var(--status-supported-text)' }}>
          <strong>Linked Task Target:</strong> {initialTask.title} ({initialTask.asset})
        </div>
      )}

      {/* Main Form Card */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Observation Details</h2>
            <p className="card-subtitle">Required fields are marked with an asterisk (*)</p>
          </div>
          <span style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--color-accent-teal)', backgroundColor: 'var(--status-supported-bg)', padding: '2px 8px', borderRadius: 'var(--radius-full)' }}>
            Responder Verification
          </span>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: 'var(--space-5)' }}>
          {formError && (
            <div style={{ padding: 'var(--space-3)', backgroundColor: '#feecee', border: '1px solid #fecdd3', borderRadius: 'var(--radius-md)', color: '#a12a34', fontSize: 'var(--font-size-xs)', marginBottom: 'var(--space-4)' }}>
              {formError}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 'var(--space-4)' }}>
            {/* Asset / Exact Location */}
            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label className="form-label" htmlFor="obs-asset">
                Asset / Exact Geographic Location *
              </label>
              <input
                id="obs-asset"
                type="text"
                value={asset}
                onChange={(e) => setAsset(e.target.value)}
                className="form-input"
                required
                placeholder="e.g. Route R-12 Coastal Highway KM 14-22"
              />
              <span className="form-hint">Specify exact mile-marker, building entrance, or survey station inspected.</span>
            </div>

            {/* Property Checked */}
            <div className="form-group">
              <label className="form-label" htmlFor="obs-property">
                Property Checked *
              </label>
              <select
                id="obs-property"
                value={property}
                onChange={(e) => setProperty(e.target.value)}
                className="form-select"
                required
              >
                <option value="Accessibility">Accessibility / Passability</option>
                <option value="Remaining Capacity">Remaining Capacity</option>
                <option value="Operational Status">Operational Status</option>
                <option value="Visible Hazard / Water Depth">Visible Hazard / Water Depth</option>
                <option value="Warning Applicability">Warning Applicability</option>
              </select>
            </div>

            {/* Observed Value / State */}
            <div className="form-group">
              <label className="form-label" htmlFor="obs-value">
                Observed Condition / State *
              </label>
              <select
                id="obs-value"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="form-select"
                required
              >
                <option value="Open / passable">Open / passable</option>
                <option value="Blocked / not passable">Blocked / not passable</option>
                <option value="Open with restrictions">Open with restrictions</option>
                <option value="Shelter capacity available">Shelter capacity available</option>
                <option value="Shelter full / intake paused">Shelter full / intake paused</option>
                <option value="Unable to verify">Unable to verify (hazardous / obstructed)</option>
                <option value="Other / see notes">Other (detailed in notes)</option>
              </select>
            </div>

            {/* Observed At Timestamp */}
            <div className="form-group">
              <label className="form-label" htmlFor="obs-time">
                Observed At Timestamp (Local Physical Time) *
              </label>
              <input
                id="obs-time"
                type="datetime-local"
                value={observedAt}
                onChange={(e) => setObservedAt(e.target.value)}
                className="form-input"
                required
              />
              <span className="form-hint">Record the time you performed the check, not when you submit this form.</span>
            </div>

            {/* Observation Method */}
            <div className="form-group">
              <label className="form-label" htmlFor="obs-method">
                Verification Method *
              </label>
              <select
                id="obs-method"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="form-select"
                required
              >
                <option value="Direct visual inspection">Direct visual inspection</option>
                <option value="Facility manager direct headcount">Facility manager direct headcount</option>
                <option value="Physical barricade / gauge reading">Physical barricade / gauge reading</option>
                <option value="Authoritative sign / bulletin check">Authoritative sign / bulletin check</option>
                <option value="Field instrument measurement">Field instrument measurement</option>
              </select>
            </div>

            {/* Notes and Scope Limitations */}
            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label className="form-label" htmlFor="obs-notes">
                Notes & Observation Scope Limitations
              </label>
              <textarea
                id="obs-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="form-textarea"
                rows={3}
                placeholder={
                  isUnableToVerify
                    ? 'State exactly what prevented inspection (e.g. fallen power lines, floodwater depth exceeding safety protocol)...'
                    : 'Detail the exact section checked, direction of travel, and any limitations...'
                }
              />
              <span className="form-hint">
                Avoid unnecessary personal data. Explicitly note what was NOT inspected to prevent false overgeneralization.
              </span>
            </div>

            {/* Media Upload Placeholder */}
            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label className="form-label">
                Supporting Photo / Proof (Prototype Field)
              </label>
              <div
                style={{
                  padding: 'var(--space-4)',
                  border: '2px dashed var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  textAlign: 'center',
                  color: 'var(--color-text-muted)',
                  fontSize: 'var(--font-size-xs)'
                }}
              >
                <Camera size={24} style={{ margin: '0 auto 6px', color: 'var(--color-text-muted)' }} />
                <div>Click to select image or drag here</div>
                <div style={{ fontSize: '10px', marginTop: '2px' }}>
                  * Prototype does not upload files. Production implementation requires virus scanning, EXIF stripping, and protected object storage.
                </div>
              </div>
            </div>

            {/* Confirmation Checkbox */}
            <div className="form-group" style={{ gridColumn: '1 / -1', marginTop: 'var(--space-2)' }}>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-2)', cursor: 'pointer', fontSize: 'var(--font-size-xs)' }}>
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  style={{ marginTop: '2px' }}
                  required
                />
                <span style={{ fontWeight: 'var(--font-weight-semibold)', color: 'var(--color-text-primary)' }}>
                  I confirm that I am recording what I personally inspected or verified directly with responsible staff, and have distinguished my direct observation from third-party reports. *
                </span>
              </label>
            </div>
          </div>

          {/* Form Actions */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)', marginTop: 'var(--space-6)', paddingTop: 'var(--space-4)', borderTop: '1px solid var(--color-border-subtle)' }}>
            <button type="button" className="btn" onClick={handleSaveDraft}>
              <Save size={14} />
              <span>Save Browser Draft</span>
            </button>
            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
              <CheckCircle2 size={16} />
              <span>{isSubmitting ? 'Submitting...' : 'Submit Observation for Review →'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Advisory Note */}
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
        <strong>Review Boundary:</strong> Submitting an observation creates an unreviewed claim record. An authorized operations reviewer must evaluate consistency with other evidence before it is upgraded to accepted operational evidence.
      </div>
    </div>
>>>>>>> origin/priyali-clean
  );
}
