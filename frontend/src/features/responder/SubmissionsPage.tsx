import { useState } from 'react';
import { workspaceApi } from '@/api/workspaceApi';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Notice } from '@/components/ui/Notice';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { ReviewBadge } from '@/components/badges';
import { OverviewView } from '@/features/evidence/OverviewView';
import { useDrafts } from '@/hooks/useDrafts';
import { useSentLog } from '@/hooks/useSentLog';
import { variableName } from '@/lib/evidence';
import { formatWhen } from '@/lib/time';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useSession } from '@/state/SessionContext';
import { useToast } from '@/state/ToastContext';

function Drafts({ onSent }: { onSent: () => void }) {
  const { incident_key } = useRequiredIncident();
  const { bootstrap } = useSession();
  const { drafts, remove } = useDrafts();
  const { record } = useSentLog();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  /** Sends oldest first and stops at the first failure, so nothing is lost or reordered when the connection drops. */
  async function sendAll() {
    setBusy(true);
    let sent = 0;
    for (const draft of drafts) {
      try {
        const receipt = await workspaceApi.submitObservation(incident_key, draft);
        record({ client_id: draft.client_id, claim_id: receipt.claim_id ?? null, entity_key: draft.entity_key, variable_key: draft.variable_key, value: draft.value, observed_at: draft.observed_at, sent_at: new Date().toISOString() });
        remove(draft.client_id); sent++;
      } catch (e) {
        toast.show(`Sending paused: ${e instanceof Error ? e.message : 'connection lost'}. The rest stay on this device.`, 'warning');
        break;
      }
    }
    if (sent) { toast.show(`${sent} observation${sent === 1 ? '' : 's'} received. Review is still required.`, 'success'); onSent(); }
    setBusy(false);
  }

  return (
    <Panel title={`${drafts.length} waiting on this device`} subtitle="Drafts stay on this device until sent. The server records when it actually received them."
      actions={<Button variant="primary" onClick={sendAll} disabled={busy || drafts.length === 0}>{busy ? 'Sending…' : 'Send saved observations'}</Button>}>
      {drafts.length === 0 ? <EmptyState title="No unsent observations">Observations you save on the device appear here.</EmptyState> : (
        <DataTable rows={drafts} rowKey={d => d.client_id} columns={[
          { header: 'Place · property', render: d => `${d.entity_key} · ${variableName(bootstrap, d.variable_key)}` },
          { header: 'Value', render: d => String(d.value).replaceAll('_', ' ') },
          { header: 'Observed', render: d => (d.observed_at ? formatWhen(d.observed_at, 'UTC') : 'unknown time') },
          { header: '', render: d => <Button small variant="quiet" onClick={() => remove(d.client_id)}>Remove</Button> }
        ]} />
      )}
    </Panel>
  );
}

export function SubmissionsPage() {
  const { bootstrap } = useSession();
  const { sent } = useSentLog();
  return (
    <OverviewView>
      {(overview, reload) => (
        <div className="stack stack--lg">
          <PageHeader eyebrow="MY SUBMISSIONS" title="Where your observations stand."
            subtitle="Everything you send waits for independent review. Nothing here has changed the confirmed picture until it is accepted." />
          <Drafts onSent={reload} />
          <Panel title="Sent from this device">
            <DataTable rows={sent} rowKey={s => s.client_id} empty={<EmptyState title="Nothing sent yet">Observations you send appear here with their review state.</EmptyState>} columns={[
              { header: 'Place · property', render: s => `${overview.entities.find(e => e.entity_key === s.entity_key)?.name ?? s.entity_key} · ${variableName(bootstrap, s.variable_key)}` },
              { header: 'Value', render: s => String(s.value).replaceAll('_', ' ') },
              { header: 'Sent', render: s => formatWhen(s.sent_at, overview.time_zone, overview.cutoff) },
              { header: 'Review', render: s => <ReviewBadge state={overview.evidence.find(e => e.claim_id === s.claim_id)?.review_state ?? 'pending'} small /> }
            ]} />
            <Notice tone="info">A submission that has scrolled out of the visible window is shown as awaiting review until it appears again.</Notice>
          </Panel>
        </div>
      )}
    </OverviewView>
  );
}
