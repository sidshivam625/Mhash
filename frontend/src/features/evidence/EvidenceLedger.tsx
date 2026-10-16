import { useMemo, useState } from 'react';
import type { Card, Evidence, Overview } from '@/api/types/workspace';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { ReviewBadge } from '@/components/badges';
import { evidenceValue, variableName } from '@/lib/evidence';
import { formatWhen } from '@/lib/time';
import { useSession } from '@/state/SessionContext';

interface EvidenceLedgerProps {
  overview: Overview;
  onOpen: (card: Card) => void;
  /** Hide reports nobody has accepted (the public reads only what passed review). */
  reviewedOnly?: boolean;
}

/** Every report visible at the cutoff, newest first, with search. */
export function EvidenceLedger({ overview, onOpen, reviewedOnly = false }: EvidenceLedgerProps) {
  const { bootstrap } = useSession();
  const [search, setSearch] = useState('');

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return overview.evidence
      .filter(e => !reviewedOnly || ['accepted', 'not_required'].includes(e.review_state))
      .filter(e => !query || `${e.name} ${e.source} ${e.publisher} ${variableName(bootstrap, e.variable_key)}`.toLowerCase().includes(query));
  }, [overview.evidence, search, reviewedOnly, bootstrap]);

  const open = (e: Evidence) => {
    const card = overview.cards.find(c => c.entity_key === e.entity_key && c.variable_key === e.variable_key && c.scope_key === e.scope_key);
    if (card) onOpen(card);
  };
  const at = (iso: string | null) => formatWhen(iso, overview.time_zone, overview.cutoff);

  return (
    <div className="stack">
      <input className="input" type="search" placeholder="Search place, source or property…" aria-label="Search the ledger" value={search} onChange={e => setSearch(e.target.value)} />
      <DataTable rows={rows} rowKey={e => e.claim_id} empty={<EmptyState title="No matching reports">Nothing in the visible window matches.</EmptyState>} columns={[
        { header: 'Place · property', render: e => <><strong>{e.name}</strong><br /><span className="hint">{variableName(bootstrap, e.variable_key)}</span></> },
        { header: 'Reported value', render: e => evidenceValue(bootstrap, e) },
        { header: 'Source', render: e => e.source },
        { header: 'Observed', render: e => at(e.observed_end) },
        { header: 'Received', render: e => at(e.scenario_received_at ?? e.ingested_at) },
        { header: 'Review', render: e => <ReviewBadge state={e.review_state} small /> },
        { header: '', render: e => <Button small variant="quiet" onClick={() => open(e)}>Inspect →</Button> }
      ]} />
    </div>
  );
}
