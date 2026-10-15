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
import { matchingEntities, reportableEntities, reportTypes, reportConditionLabel } from './reportChoices';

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

  const places = useMemo(() => reportableEntities(overview), [overview]);
  const types = useMemo(() => reportTypes(places, bootstrap.entity_types), [places, bootstrap.entity_types]);
  const initialPlace = places.find(place => place.entity_key === prefill?.entity_key);
  const [entityType, setEntityType] = useState(initialPlace?.entity_type ?? '');
  const [entityKey, setEntityKey] = useState(initialPlace?.entity_key ?? '');
  const [placeSearch, setPlaceSearch] = useState('');
  const visiblePlaces = matchingEntities(places, entityType, placeSearch);
  const properties = overview.submission_fields.filter(f => f.entity_key === entityKey).map(f => f.variable_key);
  const [variableKey, setVariableKey] = useState(prefill?.variable_key && properties.includes(prefill.variable_key) ? prefill.variable_key : '');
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

  if (!places.length) return <Notice tone="warn">No location or event in this incident is set up to receive observations.</Notice>;

  return (
    <form className="stack" onSubmit={submit}>
      <fieldset className="report-step">
        <legend className="report-step__title">1. What are you reporting about?</legend>
        <p className="hint">Only things this incident is set up to receive reports about appear here.</p>
        <div className="report-type-grid">
          {types.map(type => (
            <label key={type.key} className={`report-type${entityType === type.key ? ' report-type--selected' : ''}`}>
              <input type="radio" name="report-type" value={type.key} checked={entityType === type.key}
                onChange={() => edited(() => { setEntityType(type.key); setEntityKey(''); setVariableKey(''); setPlaceSearch(''); setValue(''); setScope(''); })} />
              <span><strong>{type.label}</strong><small>{type.explanation}</small><small>{type.count} {type.count === 1 ? 'option' : 'options'}</small></span>
            </label>
          ))}
        </div>
      </fieldset>

      {entityType && (
        <fieldset className="report-step">
          <legend className="report-step__title">2. Which {entityType === 'hazard_event' ? 'event' : 'specific location'}?</legend>
          <p className="hint">Only {types.find(type => type.key === entityType)?.label.toLowerCase()} entries in this incident are shown.</p>
          {places.filter(place => place.entity_type === entityType).length > 6 && (
            <input className="input" type="search" value={placeSearch} placeholder="Search by name…"
              aria-label="Search locations by name" onChange={e => setPlaceSearch(e.target.value)} />
          )}
          <div className="report-place-list">
            {visiblePlaces.length ? visiblePlaces.map(place => (
              <label key={place.entity_key} className={`report-place${entityKey === place.entity_key ? ' report-place--selected' : ''}`}>
                <input type="radio" name="report-place" value={place.entity_key} checked={entityKey === place.entity_key}
                  onChange={() => edited(() => { setEntityKey(place.entity_key); setVariableKey(''); setValue(''); setScope(''); })} />
                <span>{place.name}</span>
              </label>
            )) : <p className="hint">No matching {entityType === 'hazard_event' ? 'event' : 'location'}. Try another name.</p>}
          </div>
        </fieldset>
      )}

      {entityKey && (
        <Field label="3. What did you observe?" hint="Choose the specific condition you can describe.">
          <select className="select" required value={variableKey} onChange={e => edited(() => { setVariableKey(e.target.value); setScope(''); setValue(''); })}>
            <option value="" disabled>Choose a condition…</option>
            {properties.map(key => <option key={key} value={key}>{reportConditionLabel(key, variableName(bootstrap, key))}</option>)}
          </select>
        </Field>
      )}

      {variableKey && <Field label={`4. What was its value?${unitLabel(variable?.unit_symbol)}`}>
        {variable?.value_kind === 'categorical' ? (
          <select className="select" required value={value} onChange={e => edited(() => setValue(e.target.value))}>
            <option value="" disabled>Choose…</option>
            {variable.allowed_values?.map(v => <option key={v} value={v}>{v.replaceAll('_', ' ')}</option>)}
          </select>
        ) : (
          <input className="input" type="number" required value={value} step={variable?.value_kind === 'count' ? 1 : 'any'}
            min={variable?.valid_min ?? undefined} max={variable?.valid_max ?? undefined} onChange={e => edited(() => setValue(e.target.value))} />
        )}
      </Field>}

      {variableKey && <Field label="Specific direction or section (optional)" hint="Add this only if your observation applies to one part of the selected location.">
        <input className="input" maxLength={256} value={scope} placeholder={existingScope} onChange={e => edited(() => setScope(e.target.value))} />
      </Field>}

      {variableKey && <div className="grid-2">
        <Field label="When did you see it? (your local time)">
          <input className="input" type="datetime-local" step={1} required={!timeUnknown} disabled={timeUnknown} value={observedAt} onChange={e => edited(() => setObservedAt(e.target.value))} />
        </Field>
        <label className="checkbox">
          <input type="checkbox" checked={timeUnknown} onChange={e => edited(() => setTimeUnknown(e.target.checked))} />
          I do not know when
        </label>
      </div>}

      {variableKey && <Field label="Anything a reviewer should know" hint="Describe only what you saw yourself.">
        <textarea className="textarea" rows={3} maxLength={2000} value={note} onChange={e => edited(() => setNote(e.target.value))} />
      </Field>}

      {confirming && (
        <Notice tone="info" title="Check before sending">
          {places.find(p => p.entity_key === entityKey)?.name}: {reportConditionLabel(variableKey, variableName(bootstrap, variableKey))} is {value.replaceAll('_', ' ')}
          {variable?.unit_symbol && variable.unit_symbol !== '#' ? ` ${variable.unit_symbol}` : ''}. It will wait for review and will not replace the confirmed picture.
        </Notice>
      )}
      {error && <Notice tone={error.startsWith('Saved') ? 'ok' : 'error'}>{error}</Notice>}

      <div className="row row--end">
        {allowDraft && <Button onClick={saveOnDevice} disabled={busy || !value}>Save on this device</Button>}
        <Button type="submit" variant="primary" disabled={busy || !entityType || !entityKey || !variableKey || !value}>
          {confirming ? (busy ? 'Sending…' : 'Send observation') : 'Review observation'}
        </Button>
      </div>
    </form>
  );
}
