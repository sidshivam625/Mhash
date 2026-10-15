// Historical replay: the evidence exactly as it was KNOWN at an earlier moment. Reports that arrived later, and reviews
// made later, are hidden, so a model or a person can be judged on what they could actually have seen.
import { useState, type FormEvent } from 'react';
import type { Overview } from '@/api/types/workspace';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Notice } from '@/components/ui/Notice';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { AttentionList } from '@/features/evidence/AttentionList';
import { EvidenceDrawer } from '@/features/evidence/EvidenceDrawer';
import { EvidenceLedger } from '@/features/evidence/EvidenceLedger';
import { OverviewMetrics } from '@/features/evidence/OverviewMetrics';
import { OverviewView } from '@/features/evidence/OverviewView';
import { ObservationTimeline } from '@/features/evidence/ObservationTimeline';
import { ReplayMap } from './ReplayMap';
import { formatWhen, toLocalInput } from '@/lib/time';
import type { Card } from '@/api/types/workspace';

function ReplayControls({ overview, asOf, onChange }: { overview: Overview; asOf: string | null; onChange: (iso: string | null) => void }) {
  const range = overview.replay_range;
  const [value, setValue] = useState(toLocalInput(overview.cutoff));
  if (!range) return <Notice tone="warn">There is no replayable history for this incident yet.</Notice>;

  function submit(event: FormEvent) {
    event.preventDefault();
    onChange(new Date(value).toISOString());
  }
  return (
    <form className="row" onSubmit={submit}>
      <Field label="Evidence as known at (your local time)">
        <input className="input" type="datetime-local" step={1} required value={value} min={toLocalInput(range.first_known_at)} max={toLocalInput(range.server_now)} onChange={e => setValue(e.target.value)} />
      </Field>
      <Button type="submit" variant="primary">Inspect history</Button>
      {asOf && <Button onClick={() => { onChange(null); setValue(toLocalInput(range.server_now)); }}>Return to now</Button>}
    </form>
  );
}

export function ReplayPage() {
  const [asOf, setAsOf] = useState<string | null>(null);
  const [open, setOpen] = useState<Card | null>(null);
  const [playing, setPlaying] = useState(false);
  return (
    <OverviewView asOf={asOf}>
      {overview => (
        <div className="stack stack--lg">
          <PageHeader eyebrow="HISTORICAL REPLAY" title="What was known, and when."
            subtitle={`Showing evidence known at ${formatWhen(overview.cutoff, overview.time_zone)}${asOf ? ' (historical)' : ' (now)'}.`} />
          {asOf && <Notice tone="warn" title="Historical view">Nothing that arrived or was reviewed after this moment is shown.</Notice>}
          <Panel><ReplayControls overview={overview} asOf={asOf} onChange={setAsOf} /></Panel>
          <Panel title="The map at that moment" subtitle="Scrub or play through the incident. Everything shown was known at the chosen moment, and nothing later.">
            <ReplayMap overview={overview} asOf={asOf} playing={playing} onPlaying={setPlaying} onChange={setAsOf} onOpen={setOpen} />
          </Panel>
          <OverviewMetrics overview={overview} />
          <Panel title="Observation → receipt" subtitle="Each bar runs from when something was observed to when we received it">
            <ObservationTimeline overview={overview} />
          </Panel>
          <div className="two-col">
            <Panel title="Needs another look"><AttentionList overview={overview} onOpen={setOpen} /></Panel>
            <Panel title="Report ledger"><EvidenceLedger overview={overview} onOpen={setOpen} /></Panel>
          </div>
          <EvidenceDrawer card={open} overview={overview} onClose={() => setOpen(null)} />
        </div>
      )}
    </OverviewView>
  );
}
