import { useState, type FormEvent } from 'react';
import { workspaceApi } from '@/api/workspaceApi';
import type { Card, Entity, TaskAnswer, TaskStatus, VerificationTask } from '@/api/types/workspace';
import { GeoMap } from '@/components/map/GeoMapLazy';
import { Badge, type Tone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { Notice } from '@/components/ui/Notice';
import { Panel } from '@/components/ui/Panel';
import { useAsync } from '@/hooks/useAsync';
import { usePolling } from '@/hooks/usePolling';
import { evidenceValue, variableName } from '@/lib/evidence';
import { formatDuration, formatWhen } from '@/lib/time';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useSession } from '@/state/SessionContext';
import { useToast } from '@/state/ToastContext';

const STATUS: Record<TaskStatus, { label: string; tone: Tone }> = {
  proposed: { label: 'Proposed', tone: 'neutral' }, assigned: { label: 'Waiting for a field check', tone: 'info' },
  in_progress: { label: 'Being checked', tone: 'info' }, submitted: { label: 'Answer waiting for review', tone: 'delayed' },
  reviewed: { label: 'Answer accepted: ready to close', tone: 'ok' }, resolved: { label: 'Closed', tone: 'neutral' }, cancelled: { label: 'No longer needed', tone: 'neutral' }
};
const CLOSED: TaskStatus[] = ['resolved', 'cancelled'];
const REVIEW_LABEL: Record<TaskAnswer['review_state'], string> = { pending: 'not reviewed yet', accepted: 'accepted', not_required: 'no review needed', rejected: 'rejected' };

function Answer({ answer, task, timeZone, nowIso, onClose }: { answer: TaskAnswer; task: VerificationTask; timeZone: string; nowIso: string; onClose: (claimId: number) => void }) {
  const { bootstrap } = useSession();
  const usable = ['accepted', 'not_required'].includes(answer.review_state);
  return (
    <li className="task__answer">
      <span><strong>{evidenceValue(bootstrap, answer)}</strong> · observed {formatWhen(answer.observed_end, timeZone, nowIso)} · {REVIEW_LABEL[answer.review_state]}</span>
      {usable && !CLOSED.includes(task.status) && <Button small onClick={() => onClose(answer.claim_id)}>Close the check with this report</Button>}
    </li>
  );
}

function TaskRow({ task, reasons, timeZone, nowIso, onChanged }: { task: VerificationTask; reasons: Record<string, string>; timeZone: string; nowIso: string; onChanged: () => void }) {
  const { bootstrap } = useSession();
  const { incident_key } = useRequiredIncident();
  const toast = useToast();
  const [closing, setClosing] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const status = STATUS[task.status];
  const ratio = task.priority_factors.age_ratio;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (closing === null) return;
    setBusy(true); setError('');
    try {
      await workspaceApi.resolveTask(incident_key, { task_id: task.task_id, claim_ids: [closing], rationale: note });
      toast.show('Recorded. The engine closes the check on its next run.', 'success');
      setClosing(null); setNote(''); onChanged();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not record that.'); }
    finally { setBusy(false); }
  }

  return (
    <li className="task">
      <div className="task__head">
        <span className="task__rank" aria-label={`Priority ${task.priority_rank}`}>{task.priority_rank ?? '–'}</span>
        <div className="task__title">
          <strong>{task.name}</strong> · {variableName(bootstrap, task.variable_key)}
          <div className="hint">{task.reason_codes.map(code => reasons[code] ?? code).join(' · ')}{ratio ? ` · ${ratio}× its freshness limit (${formatDuration(task.priority_factors.limit_seconds)})` : ''}</div>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      {task.answers.length > 0 && (
        <ul className="task__answers" aria-label="Reports that may answer this check">
          {task.answers.map(a => <Answer key={a.claim_id} answer={a} task={task} timeZone={timeZone} nowIso={nowIso} onClose={claim => { setClosing(claim); setError(''); }} />)}
        </ul>
      )}
      {closing !== null && (
        <form className="task__close stack" onSubmit={submit}>
          <label className="field">
            <span className="field__label">Why does this report settle the check?</span>
            <input className="input" required maxLength={2000} value={note} onChange={e => setNote(e.target.value)} />
          </label>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="row row--end"><Button onClick={() => setClosing(null)}>Cancel</Button><Button type="submit" variant="primary" disabled={busy || !note.trim()}>{busy ? 'Recording…' : 'Record'}</Button></div>
        </form>
      )}
    </li>
  );
}

/**
 * Field checks raised from the evidence picture. The engine writes them; this panel shows where each one stands and lets an
 * analyst record that accepted evidence answers it. The order is a stated product rule, never a model's output.
 */
export function FieldChecks({ timeZone, nowIso, entities, cards }: { timeZone: string; nowIso: string; entities: Entity[]; cards: Card[] }) {
  const { incident_key } = useRequiredIncident();
  const list = useAsync(signal => workspaceApi.tasks(incident_key, signal), [incident_key]);
  usePolling(list.reload, 15_000);
  const [all, setAll] = useState(false);
  const [view, setView] = useState<'list' | 'map'>('list');
  const [place, setPlace] = useState<string | null>(null);

  if (list.error) return <ErrorState message={list.error.message} onRetry={list.reload} />;
  if (!list.data) return <LoadingBlock label="Reading the field checks…" />;
  const { tasks, reasons } = list.data;
  const open = tasks.filter(t => !CLOSED.includes(t.status));
  const count = (status: TaskStatus) => open.filter(t => t.status === status).length;
  const badges: Record<string, string> = {};
  for (const t of open) if (t.priority_rank !== null && (!badges[t.entity_key] || t.priority_rank < Number(badges[t.entity_key]))) badges[t.entity_key] = String(t.priority_rank);
  const pool = place ? tasks.filter(t => t.entity_key === place) : tasks;
  const shown = all || place ? pool : open.slice(0, 6);
  const policy = tasks[0]?.priority_factors.policy_note;

  return (
    <Panel title="Field checks" subtitle={open.length ? `${open.length} open · ${count('assigned')} waiting for a field check · ${count('submitted')} answers to review · ${count('reviewed')} ready to close` : 'Nothing needs a field check right now.'}
      actions={<div className="row">
        <div className="segmented" role="group" aria-label="View">
          {(['list', 'map'] as const).map(v => <button key={v} type="button" className={`segmented__option${view === v ? ' is-active' : ''}`} aria-pressed={view === v} onClick={() => setView(v)}>{v === 'list' ? 'List' : 'Map'}</button>)}
        </div>
        {tasks.length > 6 && !place && <Button small onClick={() => setAll(v => !v)}>{all ? 'Show the top few' : `Show all ${tasks.length}`}</Button>}
      </div>}>
      {view === 'map' && (
        <div className="stack">
          <GeoMap entities={entities} cards={cards} badges={badges} selected={place} onSelect={key => setPlace(current => current === key ? null : key)} height={380} />
          <p className="hint">Numbers are priority ranks of open checks. Select a place to list only its checks{place ? '; select it again to show all.' : '.'}</p>
        </div>
      )}
      {tasks.length === 0
        ? <p className="hint">The engine has not raised any checks for this incident. Run <code>npm run engine -- --incident {incident_key}</code>.</p>
        : <ol className="task-list">{shown.map(task => <TaskRow key={task.task_id} task={task} reasons={reasons} timeZone={timeZone} nowIso={nowIso} onChanged={list.reload} />)}</ol>}
      {policy && <p className="hint">{policy}</p>}
    </Panel>
  );
}
