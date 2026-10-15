import { useState, type FormEvent } from 'react';
import { workspaceApi } from '@/api/workspaceApi';
import type { Evidence, ReviewDecision } from '@/api/types/workspace';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Notice } from '@/components/ui/Notice';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { OverviewView } from '@/features/evidence/OverviewView';
import { FieldChecks } from './FieldChecks';
import { evidenceValue, variableName } from '@/lib/evidence';
import { formatWhen } from '@/lib/time';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useSession } from '@/state/SessionContext';
import { useToast } from '@/state/ToastContext';

const DECISIONS: { value: ReviewDecision; label: string }[] = [
  { value: 'accept', label: 'Accept' }, { value: 'reject', label: 'Reject' }, { value: 'needs_info', label: 'Needs more information' }
];

function ReviewCard({ report, timeZone, nowIso, onReviewed }: { report: Evidence; timeZone: string; nowIso: string; onReviewed: () => void }) {
  const { bootstrap } = useSession();
  const { incident_key } = useRequiredIncident();
  const toast = useToast();
  const [decision, setDecision] = useState<ReviewDecision>('accept');
  const [rationale, setRationale] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await workspaceApi.review(incident_key, report.claim_id, decision, rationale);
      toast.show('Review recorded. Earlier replay cutoffs keep their original review state.', 'success');
      onReviewed();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not record the review.'); }
    finally { setBusy(false); }
  }

  return (
    <Panel title={`${report.name} · ${variableName(bootstrap, report.variable_key)}: ${evidenceValue(bootstrap, report)}`}
      subtitle={`${report.source} · observed ${formatWhen(report.observed_end, timeZone, nowIso)} · received ${formatWhen(report.scenario_received_at ?? report.ingested_at, timeZone, nowIso)}`}>
      <form className="stack" onSubmit={submit}>
        {report.note && <p className="report__note">{report.note}</p>}
        <div className="grid-2">
          <Field label="Decision">
            <select className="select" value={decision} onChange={e => setDecision(e.target.value as ReviewDecision)}>
              {DECISIONS.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
            </select>
          </Field>
          <Field label="What evidence supports this decision?">
            <input className="input" required maxLength={2000} value={rationale} onChange={e => setRationale(e.target.value)} />
          </Field>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="row row--end"><Button type="submit" variant="primary" disabled={busy || !rationale.trim()}>{busy ? 'Recording…' : 'Record review'}</Button></div>
      </form>
    </Panel>
  );
}

/** Reports waiting for a second pair of eyes. Reviews are added, never edited, so the history stays intact. */
export function ReviewPage() {
  return (
    <OverviewView>
      {(overview, reload) => {
        const pending = overview.evidence.filter(e => e.review_state === 'pending');
        return (
          <div className="stack stack--lg">
            <PageHeader eyebrow="VERIFY" title="What needs checking, and what needs a second look?"
              subtitle="Field checks come from the evidence picture. Reports are reviewed without rewriting their history, and you cannot review one you submitted yourself." />
            <FieldChecks timeZone={overview.time_zone} nowIso={overview.cutoff} entities={overview.entities} cards={overview.cards} />
            {pending.length === 0
              ? <EmptyState title="Nothing waiting">No report is awaiting review in this window.</EmptyState>
              : pending.map(report => <ReviewCard key={report.claim_id} report={report} timeZone={overview.time_zone} nowIso={overview.cutoff} onReviewed={reload} />)}
          </div>
        );
      }}
    </OverviewView>
  );
}
