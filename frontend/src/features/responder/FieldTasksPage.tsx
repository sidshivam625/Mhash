import { useNavigate } from 'react-router-dom';
import { workspaceApi } from '@/api/workspaceApi';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { Notice } from '@/components/ui/Notice';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { useAsync } from '@/hooks/useAsync';
import { formatWhen } from '@/lib/time';
import { useRequiredIncident } from '@/state/IncidentContext';

export function FieldTasksPage() {
  const { incident_key } = useRequiredIncident();
  const navigate = useNavigate();
  const checks = useAsync(signal => workspaceApi.checks(incident_key, signal), [incident_key]);

  return (
    <div className="stack stack--lg">
      <PageHeader eyebrow="MY FIELD TASKS" title="What needs a fresh observation?"
        subtitle="Checks assigned to you. Submitting an observation adds evidence; it does not close the check by itself." />
      {checks.error ? <ErrorState message={checks.error.message} onRetry={checks.reload} />
        : !checks.data ? <LoadingBlock />
          : checks.data.length === 0 ? <EmptyState title="Nothing assigned">No checks are assigned to you in this incident.</EmptyState>
            : checks.data.map(task => (
              <Panel key={task.task_id} title={task.name} subtitle={task.status.replaceAll('_', ' ')}
                actions={<Button variant="primary" onClick={() => navigate('/field/submit', { state: { entity_key: task.entity_key, variable_key: task.variable_key } })}>Record an observation →</Button>}>
                <p>{task.required_observation}</p>
                {task.due_at && <p className="hint">Due {formatWhen(task.due_at, 'UTC')} UTC</p>}
              </Panel>
            ))}
      <Notice tone="info">Your observations are labelled as field reports and wait for independent review before they change the picture.</Notice>
    </div>
  );
}
