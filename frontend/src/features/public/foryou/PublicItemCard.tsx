import { HelpCircle, Pin, PinOff, Share2 } from 'lucide-react';
import type { PublicItem } from '@/api/types/public';
import { Button } from '@/components/ui/Button';
import { StateBadge, DisagreementBadge } from '@/components/badges';
import { formatAgo, formatClock, formatWhen } from '@/lib/time';
import { useLanguage } from '@/state/LanguageContext';

interface PublicItemCardProps {
  item: PublicItem;
  timeZone: string;
  nowIso: string;
  pinned: boolean;
  onTogglePin: () => void;
  onExplain: () => void;
  onShare: () => void;
}

/** One place-and-property with how old its newest evidence is. Never states that anything is safe. */
export function PublicItemCard({ item, timeZone, nowIso, pinned, onTogglePin, onExplain, onShare }: PublicItemCardProps) {
  const { t } = useLanguage();
  return (
    <article className="item-card">
      <header className="item-card__head">
        <h3>{item.name}</h3>
        <StateBadge state={item.state} small />
      </header>
      <p className="item-card__property">{item.variable_name}</p>
      <p className="item-card__value">{item.value ?? t(item.state === 'unconfirmed' ? 'Not confirmed yet' : 'No report')}</p>

      {item.observed_end && (
        <p className="item-card__meta">
          {t('Reported')} {formatWhen(item.observed_end, timeZone, nowIso)} · {formatAgo(item.age_seconds)}
          {item.stale_at && <> · {t('Likely out of date by about')} {formatClock(item.stale_at, timeZone)}</>}
        </p>
      )}
      {item.state === 'stale' && <p className="item-card__warning">{t('Nothing newer has been reported. This may no longer hold.')}</p>}
      {item.newer_unreviewed && (
        <p className="item-card__warning">
          {t('A newer report is awaiting review.')} ({item.newer_unreviewed.value}, {formatWhen(item.newer_unreviewed.observed_end, timeZone, nowIso)})
        </p>
      )}
      {item.conflict && <p><DisagreementBadge kind={item.conflict.kind} /></p>}

      <footer className="item-card__actions">
        <Button small variant="quiet" onClick={onExplain}><HelpCircle size={14} aria-hidden /> {t('Why shown like this?')}</Button>
        <Button small variant="quiet" onClick={onShare}><Share2 size={14} aria-hidden /> {t('Share')}</Button>
        <Button small variant="quiet" onClick={onTogglePin} aria-pressed={pinned}>
          {pinned ? <><PinOff size={14} aria-hidden /> {t('Unpin')}</> : <><Pin size={14} aria-hidden /> {t('Pin')}</>}
        </Button>
      </footer>
    </article>
  );
}
