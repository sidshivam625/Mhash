import { workspaceApi } from '@/api/workspaceApi';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { Notice } from '@/components/ui/Notice';
import { useAsync } from '@/hooks/useAsync';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useSession } from '@/state/SessionContext';
import { useToast } from '@/state/ToastContext';
import { ObservationForm, type Prefill } from './ObservationForm';

function ReportBody({ prefill, onDone }: { prefill: Prefill; onDone: () => void }) {
  const { incident_key } = useRequiredIncident();
  const { role } = useSession();
  const toast = useToast();
  const overview = useAsync(signal => workspaceApi.overview(incident_key, null, signal), [incident_key]);

  if (overview.error) return <ErrorState message={overview.error.message} onRetry={overview.reload} />;
  if (!overview.data) return <LoadingBlock />;
  const channel = role === 'responder' ? 'responder' : 'public';
  if (overview.data.incident.data_mode === 'archive' || !overview.data.channels.includes(channel) || !overview.data.submission_fields.length) {
    return <Notice tone="warn">Observations cannot be added to this incident right now.</Notice>;
  }
  return (
    <ObservationForm overview={overview.data} prefill={prefill}
      onSent={receipt => {
        toast.show(receipt.duplicate ? 'That observation was already received.' : 'Received. It is awaiting review; it has not replaced the confirmed picture.', 'success');
        onDone();
      }} />
  );
}

/** "Share an observation": open from anywhere through useReport(). */
export function ReportDialog({ prefill, onClose }: { prefill: Prefill | null; onClose: () => void }) {
  return (
    <Dialog open={prefill !== null} onClose={onClose} title="What did you see?" subtitle="Reports are reviewed before they can change the picture.">
      {prefill && <ReportBody prefill={prefill} onDone={onClose} />}
    </Dialog>
  );
}
