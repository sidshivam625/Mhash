// CSV import: map columns, preview what would be accepted or quarantined, then commit. Original bytes are preserved
// server-side with a SHA-256, every imported claim enters review, and re-importing the same rows creates nothing new.
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { workspaceApi } from '@/api/workspaceApi';
import type { ImportMapping, ImportPreview } from '@/api/types/workspace';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { Field } from '@/components/ui/Field';
import { Notice } from '@/components/ui/Notice';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useToast } from '@/state/ToastContext';

const MAX_CSV_BYTES = 256 * 1024;
const COLUMNS: (keyof ImportMapping)[] = ['entity_key', 'variable_key', 'value', 'observed_at', 'record_key', 'scope_key', 'unit_key'];
const DEFAULT_MAPPING = Object.fromEntries(COLUMNS.map(c => [c, c])) as unknown as ImportMapping;

function PreviewTable({ preview }: { preview: ImportPreview }) {
  return (
    <>
      <div className="row">
        <Badge tone="neutral">{preview.total} rows</Badge>
        <Badge tone="ok">{preview.ready} ready</Badge>
        <Badge tone={preview.quarantined ? 'warn' : 'neutral'}>{preview.quarantined} to quarantine</Badge>
        <Badge tone="neutral">{preview.unknown_times} unknown observation times</Badge>
      </div>
      <DataTable rows={preview.outcomes} rowKey={o => o.row} columns={[
        { header: 'Row', render: o => o.row },
        { header: 'Result', render: o => <Badge tone={o.status === 'ready' ? 'ok' : 'warn'} small>{o.status}</Badge> },
        { header: 'Place · property', render: o => (o.entity_key ? `${o.entity_key} · ${o.variable_key}` : '—') },
        { header: 'Value or issue', render: o => o.reason ?? String(o.value ?? '') }
      ]} />
    </>
  );
}

export function ImportsPage() {
  const { incident_key } = useRequiredIncident();
  const toast = useToast();
  const [csv, setCsv] = useState('');
  const [mapping, setMapping] = useState<ImportMapping>(DEFAULT_MAPPING);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [committed, setCommitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_CSV_BYTES) return setError('The CSV must be at most 256 KiB.');
    setCsv(await file.text()); setError('');
  }

  async function analyse(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(''); setCommitted(false);
    try { setPreview(await workspaceApi.previewImport(incident_key, csv, mapping)); }
    catch (e) { setPreview(null); setError(e instanceof Error ? e.message : 'Could not analyse the file.'); }
    finally { setBusy(false); }
  }

  async function commit() {
    if (!preview) return;
    setBusy(true); setError('');
    try {
      const result = await workspaceApi.commitImport(incident_key, preview.job_id);
      setCommitted(true);
      toast.show(`Imported ${result.imported} new, ${result.duplicates} duplicate, ${result.quarantined} quarantined. Claims await independent review.`, 'success');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not commit the import.'); }
    finally { setBusy(false); }
  }

  return (
    <div className="stack stack--lg">
      <PageHeader eyebrow="IMPORT DESK" title="Bring the evidence together."
        subtitle="Up to 500 observations per CSV. Invalid rows are explained before anything is committed, and all imported claims enter review." />
      <Panel title="Preview before publishing">
        <form className="stack" onSubmit={analyse}>
          <Field label="Choose a CSV"><input className="input" type="file" accept=".csv,text/csv" onChange={chooseFile} /></Field>
          <Field label="Or paste its contents"><textarea className="textarea mono" rows={8} required value={csv} onChange={e => setCsv(e.target.value)} placeholder={COLUMNS.join(',')} /></Field>
          <details>
            <summary>Column mapping</summary>
            <div className="grid-2">
              {COLUMNS.map(column => (
                <Field key={column} label={column}><input className="input" maxLength={100} value={mapping[column]} onChange={e => setMapping({ ...mapping, [column]: e.target.value })} /></Field>
              ))}
            </div>
          </details>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="row row--end"><Button type="submit" variant="primary" disabled={busy || !csv.trim()}>Analyse import</Button></div>
        </form>
      </Panel>
      {preview && (
        <Panel title="Import preview" subtitle="Original bytes are preserved with a SHA-256">
          <div className="stack">
            <PreviewTable preview={preview} />
            <div className="row row--end"><Button variant="primary" onClick={commit} disabled={busy || committed || preview.ready === 0}>{committed ? 'Committed' : 'Commit this import'}</Button></div>
          </div>
        </Panel>
      )}
    </div>
  );
}
