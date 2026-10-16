import { useState } from 'react';
import type { Card } from '@/api/types/workspace';
import { GeoMap } from '@/components/map/GeoMapLazy';
import { DataTable } from '@/components/ui/DataTable';
import { Notice } from '@/components/ui/Notice';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { DisagreementBadge } from '@/components/badges';
import { AttentionList } from '@/features/evidence/AttentionList';
import { EvidenceDrawer } from '@/features/evidence/EvidenceDrawer';
import { OverviewMetrics } from '@/features/evidence/OverviewMetrics';
import { OverviewView } from '@/features/evidence/OverviewView';
import { evidenceValue, variableName } from '@/lib/evidence';
import { formatDuration, formatWhen } from '@/lib/time';
import { useSession } from '@/state/SessionContext';

export function AnalysisPage() {
  const { bootstrap } = useSession();
  const [open, setOpen] = useState<Card | null>(null);
  return (
    <OverviewView>
      {overview => {
        const disputed = overview.cards.filter(c => c.comparison);
        return (
          <div className="stack stack--lg">
            <PageHeader eyebrow="ANALYSIS" title="How good is the picture?"
              subtitle={`Evidence as known at ${formatWhen(overview.cutoff, overview.time_zone)}. Counts describe the evidence, not the hazard.`} />
            <Notice tone="info" title="No statistical model is connected">
              Everything on this page is a count of evidence states computed from the database. None of it is a prediction or a probability.
            </Notice>
            <OverviewMetrics overview={overview} />
            <Panel title="Where the evidence is thin" subtitle="Real terrain. Colour places by how current their newest report is, or by the reported hazard level. Select a place to inspect it.">
              <GeoMap entities={overview.entities} cards={overview.cards} selected={open?.entity_key ?? null} height={520}
                onSelect={key => setOpen(overview.cards.find(c => c.entity_key === key) ?? null)} />
            </Panel>
            <Panel title="Needs another look" subtitle="Oldest first">
              <AttentionList overview={overview} onOpen={setOpen} limit={8} />
            </Panel>
            <Panel title="Differing reports" subtitle="Overlapping times with different values are disagreements; otherwise a change over time">
              <DataTable rows={disputed} rowKey={c => `${c.entity_key}|${c.variable_key}|${c.scope_key}`}
                empty={<p className="hint">No tracked property has differing reports at this time.</p>}
                columns={[
                  { header: 'Place · property', render: c => <><strong>{c.name}</strong><br /><span className="hint">{variableName(bootstrap, c.variable_key)}</span></> },
                  { header: 'Current value', render: c => evidenceValue(bootstrap, c.current) },
                  { header: 'Kind', render: c => c.comparison && <DisagreementBadge kind={c.comparison.kind} /> },
                  { header: 'Age', render: c => formatDuration(c.age_seconds) },
                  { header: '', render: c => <button type="button" className="link-button" onClick={() => setOpen(c)}>Inspect →</button> }
                ]} />
            </Panel>
            <EvidenceDrawer card={open} overview={overview} onClose={() => setOpen(null)} />
          </div>
        );
      }}
    </OverviewView>
  );
}
