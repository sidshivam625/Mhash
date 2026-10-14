// Records what someone saw: where, which property, what value, and WHEN they saw it. The observation time is kept
// separate from the time the server receives it, so a report written offline is judged by when it was true.
import { useMemo, useState, type FormEvent } from 'react';
import { ApiError } from '@/api/http';
import type { ObservationInput, ObservationReceipt, Overview } from '@/api/types/workspace';
import { workspaceApi } from '@/api/workspaceApi';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Notice } from '@/components/ui/Notice';
import { useDrafts } from '@/hooks/useDrafts';
import { variableName, variableOf } from '@/lib/evidence';
import { toLocalInput } from '@/lib/time';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useSession } from '@/state/SessionContext';

export interface Prefill {
  entity_key?: string;
  variable_key?: string;
  note?: string;
}

interface ObservationFormProps {
  overview: Overview;
  prefill?: Prefill;
  /** Offer "save on this device" (responders working with poor connectivity). */
  allowDraft?: boolean;
  onSent: (receipt: ObservationReceipt, input: ObservationInput) => void;
}

/** A plain count has the symbol '#', which reads as noise in a label. */
const unitLabel = (symbol: string | null | undefined) => (symbol && symbol !== '#' ? ` (${symbol})` : '');
const nowLocal = () => toLocalInput(new Date().toISOString());

export function ObservationForm({ overview, prefill, allowDraft = false, onSent }: ObservationFormProps) {
  const { bootstrap } = useSession();
  const { incident_key } = useRequiredIncident();
  const { add: saveDraft } = useDrafts();

  const places = useMemo(
    () => overview.entities.filter(e => overview.submission_fields.some(f => f.entity_key === e.entity_key)),
    [overview]
  );
  const [entityKey, setEntityKey] = useState(prefill?.entity_key && places.some(p => p.entity_key === prefill.entity_key) ? prefill.entity_key : places[0]?.entity_key ?? '');
  const properties = overview.submission_fields.filter(f => f.entity_key === entityKey).map(f => f.variable_key);
  const [variableKey, setVariableKey] = useState(prefill?.variable_key && properties.includes(prefill.variable_key) ? prefill.variable_key : properties[0] ?? '');
  const variable = variableOf(bootstrap, variableKey);

  const [value, setValue] = useState('');
  const [scope, setScope] = useState('');
  const [observedAt, setObservedAt] = useState(nowLocal);
  const [timeUnknown, setTimeUnknown] = useState(false);
  const [note, setNote] = useState(prefill?.note ?? '');
  const [clientId, setClientId] = useState(() => crypto.randomUUID());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Reuse the scope other reports use for this place and property, so a new report lines up with them.
  const existingScope = overview.cards.find(c => c.entity_key === entityKey && c.variable_key === variableKey)?.scope_key ?? '';
  const effectiveScope = scope || existingScope;

  function build(): ObservationInput {
    return {
      client_id: clientId, entity_key: entityKey, variable_key: variableKey, value,
      observed_at: timeUnknown ? null : new Date(observedAt).toISOString(), scope_key: effectiveScope, note
    };
  }
  const edited = (change: () => void) => { change(); setConfirming(false); setError(''); };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!confirming) { setConfirming(true); return; }       // first press shows the summary, second sends
    setBusy(true); setError('');
    try {
      const input = build();
      onSent(await workspaceApi.submitObservation(incident_key, input), input);
      setClientId(crypto.randomUUID()); setValue(''); setNote(''); setConfirming(false);
    } catch (e) {
      setError(e instanceof ApiError && e.offline && allowDraft ? 'No connection. Save this observation on the device and send it later.' : e instanceof Error ? e.message : 'Could not send.');
    } finally { setBusy(false); }
  }

  function saveOnDevice() {
    try {
      saveDraft(build());
      setClientId(crypto.randomUUID()); setValue(''); setNote(''); setConfirming(false);
      setError('Saved on this device. Send it from My submissions when you are connected.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save.'); }
  }

  if (!places.length) return <Notice tone="warn">No place in this incident is set up to receive observations.</Notice>;

  return (
    <form className="stack" onSubmit={submit}>
      <div className="grid-2">
        <Field label="Place">
          <select className="select" value={entityKey} onChange={e => edited(() => {
            setEntityKey(e.target.value);
            setVariableKey(overview.submission_fields.find(f => f.entity_key === e.target.value)?.variable_key ?? '');
            setScope('');
          })}>
            {places.map(p => <option key={p.entity_key} value={p.entity_key}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Property">
          <select className="select" value={variableKey} onChange={e => edited(() => { setVariableKey(e.target.value); setScope(''); })}>
            {properties.map(key => <option key={key} value={key}>{variableName(bootstrap, key)}</option>)}
          </select>
        </Field>
      </div>

      <Field label={`Value${unitLabel(variable?.unit_symbol)}`}>
        {variable?.value_kind === 'categorical' ? (
          <select className="select" required value={value} onChange={e => edited(() => setValue(e.target.value))}>
            <option value="" disabled>Choose…</option>
            {variable.allowed_values?.map(v => <option key={v} value={v}>{v.replaceAll('_', ' ')}</option>)}
          </select>
        ) : (
          <input className="input" type="number" required value={value} step={variable?.value_kind === 'count' ? 1 : 'any'}
            min={variable?.valid_min ?? undefined} max={variable?.valid_max ?? undefined} onChange={e => edited(() => setValue(e.target.value))} />
        )}
      </Field>

      <Field label="Direction or section (optional)" hint="Match the section you saw, if the place has more than one.">
        <input className="input" maxLength={256} value={scope} placeholder={existingScope} onChange={e => edited(() => setScope(e.target.value))} />
      </Field>

      <div className="grid-2">
        <Field label="When did you see it? (your local time)">
          <input className="input" type="datetime-local" step={1} required={!timeUnknown} disabled={timeUnknown} value={observedAt} onChange={e => edited(() => setObservedAt(e.target.value))} />
        </Field>
        <label className="checkbox">
          <input type="checkbox" checked={timeUnknown} onChange={e => edited(() => setTimeUnknown(e.target.checked))} />
          I do not know when
        </label>
      </div>

      <Field label="Anything a reviewer should know" hint="Describe only what you saw yourself.">
        <textarea className="textarea" rows={3} maxLength={2000} value={note} onChange={e => edited(() => setNote(e.target.value))} />
      </Field>

      {confirming && (
        <Notice tone="info" title="Check before sending">
          {places.find(p => p.entity_key === entityKey)?.name}: {variableName(bootstrap, variableKey)} is {value.replaceAll('_', ' ')}
          {variable?.unit_symbol && variable.unit_symbol !== '#' ? ` ${variable.unit_symbol}` : ''}. It will wait for review and will not replace the confirmed picture.
        </Notice>
      )}
      {error && <Notice tone={error.startsWith('Saved') ? 'ok' : 'error'}>{error}</Notice>}

      <div className="row row--end">
        {allowDraft && <Button onClick={saveOnDevice} disabled={busy || !value}>Save on this device</Button>}
        <Button type="submit" variant="primary" disabled={busy || !entityKey || !variableKey}>
          {confirming ? (busy ? 'Sending…' : 'Send observation') : 'Review observation'}
        </Button>
      </div>
    </form>
  );
}
