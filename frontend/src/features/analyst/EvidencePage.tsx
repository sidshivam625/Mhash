import { useState } from 'react';
import type { Card } from '@/api/types/workspace';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { CardBrowser } from '@/features/evidence/CardBrowser';
import { EvidenceDrawer } from '@/features/evidence/EvidenceDrawer';
import { EvidenceLedger } from '@/features/evidence/EvidenceLedger';
import { EvidenceSearch } from '@/features/evidence/EvidenceSearch';
import { OverviewView } from '@/features/evidence/OverviewView';

/** Every property, and the ledger of reports behind them, including ones nobody has reviewed. */
export function EvidencePage() {
  const [open, setOpen] = useState<Card | null>(null);
  return (
    <OverviewView>
      {overview => (
        <div className="stack stack--lg">
          <PageHeader eyebrow="EVIDENCE EXPLORER" title="Find and compare reports."
            subtitle="Search the incident's source passages, find related wording, and inspect why two claims differ." />
          <Panel title="Search evidence" subtitle="Searches the full incident, beyond the overview's recent-report window"><EvidenceSearch overview={overview} /></Panel>
          <Panel title="Properties"><CardBrowser overview={overview} onOpen={setOpen} /></Panel>
          <Panel title="Recent report ledger" subtitle={`${overview.evidence.length} visible in this overview`}><EvidenceLedger overview={overview} onOpen={setOpen} /></Panel>
          <EvidenceDrawer card={open} overview={overview} onClose={() => setOpen(null)} />
        </div>
      )}
    </OverviewView>
  );
}
