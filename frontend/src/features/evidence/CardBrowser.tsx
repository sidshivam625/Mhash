import { useMemo, useState } from 'react';
import type { Card, Overview } from '@/api/types/workspace';
import { EmptyState } from '@/components/ui/EmptyState';
import { entityTypeLabel } from '@/lib/evidence';
import { useSession } from '@/state/SessionContext';
import { CardTile } from './CardTile';

/** All tracked properties as tiles, filterable by kind of place and searchable by name. */
export function CardBrowser({ overview, onOpen }: { overview: Overview; onOpen: (card: Card) => void }) {
  const { bootstrap } = useSession();
  const [type, setType] = useState('all');
  const [search, setSearch] = useState('');
  const types = useMemo(() => [...new Set(overview.cards.map(c => c.entity_type))], [overview.cards]);
  const query = search.trim().toLowerCase();
  const cards = overview.cards.filter(c => (type === 'all' || c.entity_type === type) && (!query || `${c.name} ${c.entity_key}`.toLowerCase().includes(query)));

  return (
    <div className="stack">
      <div className="chips" role="group" aria-label="Filter by kind of place">
        {['all', ...types].map(t => (
          <button key={t} type="button" className={`chip${type === t ? ' is-active' : ''}`} aria-pressed={type === t} onClick={() => setType(t)}>
            {t === 'all' ? 'All' : entityTypeLabel(bootstrap, t)}
          </button>
        ))}
      </div>
      <input className="input" type="search" placeholder="Find a tracked place…" aria-label="Find a tracked place" value={search} onChange={e => setSearch(e.target.value)} />
      {cards.length === 0
        ? <EmptyState title="No tracked properties match">Try a different search or filter.</EmptyState>
        : <div className="card-grid">{cards.map(c => <CardTile key={`${c.entity_key}|${c.variable_key}|${c.scope_key}`} card={c} onOpen={onOpen} />)}</div>}
    </div>
  );
}
