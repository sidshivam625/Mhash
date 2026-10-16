// The badges every screen uses for evidence state. One place, so "Out of date" always looks and reads the same.
import { CheckCircle2, Clock, Eye, HelpCircle, ShieldX, TriangleAlert, FileQuestion } from 'lucide-react';
import type { ItemState } from '@/api/types/public';
import { Badge, type Tone } from './ui/Badge';
import { useLanguage } from '@/state/LanguageContext';

const STATE: Record<ItemState, { label: string; tone: Tone; Icon: typeof Clock }> = {
  fresh: { label: 'Recent', tone: 'ok', Icon: CheckCircle2 },
  stale: { label: 'Out of date', tone: 'warn', Icon: Clock },
  unconfirmed: { label: 'Awaiting review', tone: 'info', Icon: Eye },
  unknown_time: { label: 'Time unknown', tone: 'neutral', Icon: HelpCircle },
  no_report: { label: 'No report', tone: 'neutral', Icon: FileQuestion },
  no_rule: { label: 'No freshness rule', tone: 'neutral', Icon: HelpCircle }
};

export function StateBadge({ state, small }: { state: ItemState; small?: boolean }) {
  const { t } = useLanguage();
  const { label, tone, Icon } = STATE[state];
  return <Badge tone={tone} small={small} icon={<Icon size={small ? 11 : 13} aria-hidden />}>{t(label as Parameters<typeof t>[0])}</Badge>;
}

const REVIEW: Record<string, { label: string; tone: Tone; Icon: typeof Clock }> = {
  accepted: { label: 'Accepted', tone: 'ok', Icon: CheckCircle2 },
  not_required: { label: 'No review needed', tone: 'neutral', Icon: CheckCircle2 },
  pending: { label: 'Awaiting review', tone: 'info', Icon: Eye },
  rejected: { label: 'Rejected', tone: 'bad', Icon: ShieldX }
};

export function ReviewBadge({ state, small }: { state: string; small?: boolean }) {
  const { t } = useLanguage();
  const { label, tone, Icon } = REVIEW[state] ?? { label: state.replaceAll('_', ' '), tone: 'neutral' as Tone, Icon: HelpCircle };
  return <Badge tone={tone} small={small} icon={<Icon size={small ? 11 : 13} aria-hidden />}>{state in REVIEW ? t(label as Parameters<typeof t>[0]) : label}</Badge>;
}

export function DisagreementBadge({ kind }: { kind: 'disagreement' | 'possible_state_change' }) {
  const { t } = useLanguage();
  return kind === 'disagreement'
    ? <Badge tone="bad" small icon={<TriangleAlert size={11} aria-hidden />}>{t('Sources disagree')}</Badge>
    : <Badge tone="delayed" small icon={<Clock size={11} aria-hidden />}>{t('Possible change over time')}</Badge>;
}
