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
  );
}
