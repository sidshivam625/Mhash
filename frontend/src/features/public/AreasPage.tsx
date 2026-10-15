import { useState } from 'react';
import type { Card, Overview } from '@/api/types/workspace';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { StateBadge } from '@/components/badges';
import { CardTile } from '@/features/evidence/CardTile';
import { EvidenceDrawer } from '@/features/evidence/EvidenceDrawer';
import { OverviewView } from '@/features/evidence/OverviewView';
import { entityTypeLabel, worstStateByEntity } from '@/lib/evidence';
import { useSession } from '@/state/SessionContext';
import { useLanguage } from '@/state/LanguageContext';

interface Place { key: string; name: string; type: string; cards: Card[] }

function groupByPlace(overview: Overview): Place[] {
  const places = new Map<string, Place>();
  for (const card of overview.cards) {
    const place = places.get(card.entity_key) ?? { key: card.entity_key, name: card.name, type: card.entity_type, cards: [] };
    place.cards.push(card);
    places.set(card.entity_key, place);
  }
  return [...places.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Place by place: every property tracked for it, under the place's least reassuring state. */
export function AreasPage() {
  const { t } = useLanguage();
  const { bootstrap } = useSession();
  const [open, setOpen] = useState<Card | null>(null);
  return (
    <OverviewView>
      {overview => {
        const worst = worstStateByEntity(overview.cards);
        return (
          <div className="stack stack--lg">
            <PageHeader eyebrow={t('AREA STATUS')} title={t('Place by place.')} subtitle={t('Each place shows the state of its least reassuring property first.')} />
            {groupByPlace(overview).map(place => {
              const state = worst[place.key];
              return (
                <Panel key={place.key} title={place.name} subtitle={entityTypeLabel(bootstrap, place.type)} actions={state && <StateBadge state={state} />}>
                  <div className="card-grid">{place.cards.map(c => <CardTile key={`${c.variable_key}|${c.scope_key}`} card={c} onOpen={setOpen} />)}</div>
                </Panel>
              );
            })}
            <EvidenceDrawer card={open} overview={overview} onClose={() => setOpen(null)} />
          </div>
        );
      }}
    </OverviewView>
  );
}
