import { useState } from 'react';
import type { Card } from '@/api/types/workspace';
import { GeoMap } from '@/components/map/GeoMapLazy';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { AttentionList } from '@/features/evidence/AttentionList';
import { CardBrowser } from '@/features/evidence/CardBrowser';
import { EvidenceDrawer } from '@/features/evidence/EvidenceDrawer';
import { OverviewMetrics } from '@/features/evidence/OverviewMetrics';
import { OverviewView } from '@/features/evidence/OverviewView';
import { formatWhen } from '@/lib/time';

/** The whole incident at a glance: counts, a schematic map, what needs another look, and every tracked property. */
export function SituationPage() {
  const [open, setOpen] = useState<Card | null>(null);
  return (
    <OverviewView>
      {overview => (
        <div className="stack stack--lg">
          <PageHeader eyebrow="SITUATION OVERVIEW" title="Your area, right now."
            subtitle={`As of ${formatWhen(overview.cutoff, overview.time_zone)}. See what was reported and what needs another look.`} />
          <OverviewMetrics overview={overview} />
          <Panel title="Where things are" subtitle="A real map of the area. Colours show how current the newest report is, or the reported hazard level. Select a place for its evidence.">
            <GeoMap entities={overview.entities} cards={overview.cards} selected={open?.entity_key ?? null} height={520}
              onSelect={key => setOpen(overview.cards.find(c => c.entity_key === key) ?? null)} />
          </Panel>
          <Panel title="What needs another look" subtitle="Old, unconfirmed or disputed">
            <AttentionList overview={overview} onOpen={setOpen} />
          </Panel>
          <Panel title="Every tracked property"><CardBrowser overview={overview} onOpen={setOpen} /></Panel>
          <EvidenceDrawer card={open} overview={overview} onClose={() => setOpen(null)} />
        </div>
      )}
    </OverviewView>
  );
}
