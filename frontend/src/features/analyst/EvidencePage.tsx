import { useState } from 'react';
import type { Card } from '@/api/types/workspace';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { CardBrowser } from '@/features/evidence/CardBrowser';
import { EvidenceDrawer } from '@/features/evidence/EvidenceDrawer';
import { EvidenceLedger } from '@/features/evidence/EvidenceLedger';
import { OverviewView } from '@/features/evidence/OverviewView';

/** Every property, and the ledger of reports behind them, including ones nobody has reviewed. */
export function EvidencePage() {
  const [open, setOpen] = useState<Card | null>(null);
  return (
    <OverviewView>
      {overview => (
        <div className="stack stack--lg">
          <PageHeader eyebrow="EVIDENCE EXPLORER" title="Every report has a history."
            subtitle="Observation time, delivery delay and review state, side by side. Open any line to see all the reports behind it." />
          <Panel title="Properties"><CardBrowser overview={overview} onOpen={setOpen} /></Panel>
          <Panel title="Report ledger" subtitle={`${overview.evidence.length} visible reports`}><EvidenceLedger overview={overview} onOpen={setOpen} /></Panel>
          <EvidenceDrawer card={open} overview={overview} onClose={() => setOpen(null)} />
        </div>
      )}
    </OverviewView>
  );
}
