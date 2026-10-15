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
import { useLanguage } from '@/state/LanguageContext';

/** The whole incident at a glance: counts, a schematic map, what needs another look, and every tracked property. */
export function SituationPage() {
  const { t } = useLanguage();
  const [open, setOpen] = useState<Card | null>(null);
  return (
    <OverviewView>
      {overview => (
        <div className="stack stack--lg">
          <PageHeader eyebrow={t('SITUATION OVERVIEW')} title={t('Your area, right now.')}
            subtitle={t('As of {time}. See what was reported and what needs another look.', { time: formatWhen(overview.cutoff, overview.time_zone) })} />
          <OverviewMetrics overview={overview} />
          <Panel title={t('Where things are')} subtitle={t('A real map of the area. Colours show how current the newest report is, or the reported hazard level. Select a place for its evidence.')}>
            <GeoMap entities={overview.entities} cards={overview.cards} selected={open?.entity_key ?? null} height={520}
              onSelect={key => setOpen(overview.cards.find(c => c.entity_key === key) ?? null)} />
          </Panel>
          <Panel title={t('What needs another look')} subtitle={t('Old, unconfirmed or disputed')}>
            <AttentionList overview={overview} onOpen={setOpen} />
          </Panel>
          <Panel title={t('Every tracked property')}><CardBrowser overview={overview} onOpen={setOpen} /></Panel>
          <EvidenceDrawer card={open} overview={overview} onClose={() => setOpen(null)} />
        </div>
      )}
    </OverviewView>
  );
}
