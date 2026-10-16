import { useState } from 'react';
import { Download, Link2, Share } from 'lucide-react';
import { publicApi } from '@/api/publicApi';
import type { CreatedCard } from '@/api/types/public';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { useAsync } from '@/hooks/useAsync';
import { formatClock } from '@/lib/time';
import { cardToPng } from '@/lib/cardImage';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useLanguage } from '@/state/LanguageContext';
import { useToast } from '@/state/ToastContext';

function CardBody({ entityKeys }: { entityKeys: string[] }) {
  const { incident_key } = useRequiredIncident();
  const { language, t } = useLanguage();
  const toast = useToast();
  // A card is a stored snapshot, so it is made on request rather than every time the dialog renders.
  const [requested, setRequested] = useState(false);
  const created = useAsync(
    async () => (requested ? publicApi.createCard(incident_key, entityKeys, language) : null),
    [requested, incident_key, entityKeys.join(','), language]
  );

  if (!requested) {
    return (
      <div className="stack">
        <p>{t('This saves a snapshot of what is known right now, as an image with a link and QR code to the live version.')}</p>
        <div className="row row--end"><Button variant="primary" onClick={() => setRequested(true)}>{t('Make the card')}</Button></div>
      </div>
    );
  }
  if (created.error) return <ErrorState message={created.error.message} onRetry={created.reload} />;
  if (!created.data) return <LoadingBlock label={t('Making your card…')} />;
  const card = created.data;

  const download = async () => {
    try {
      const blob = await cardToPng(card.image_url);
      const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${card.code}.png` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    } catch { toast.show(t('Could not make a PNG here. Copy the link instead.'), 'warning'); }
  };
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(card.url); toast.show(t('Link copied.'), 'success'); }
    catch { toast.show(card.url); }
  };
  const share = async () => {
    try {
      const file = new File([await cardToPng(card.image_url)], `${card.code}.png`, { type: 'image/png' });
      await navigator.share(navigator.canShare?.({ files: [file] }) ? { files: [file], text: card.url } : { url: card.url });
    } catch { /* cancelled or unsupported */ }
  };

  return (
    <div className="stack">
      <img className="share-card" src={card.image_url} alt={describe(card)} />
      <p className="hint">
        {t('The image says when it was true')}{card.stale_by ? ` ${t('and when it will probably stop being true')}` : ''}. {t('Anyone who scans the code sees the live version.')}
      </p>
      <div className="row row--end">
        <Button onClick={download}><Download size={14} aria-hidden /> {t('Download image')}</Button>
        <Button onClick={copyLink}><Link2 size={14} aria-hidden /> {t('Copy link')}</Button>
        {'share' in navigator && <Button variant="primary" onClick={share}><Share size={14} aria-hidden /> {t('Share…')}</Button>}
      </div>
    </div>
  );
}

const describe = (card: CreatedCard) =>
  `Share card ${card.code}, as of ${formatClock(card.as_of, card.time_zone)}${card.stale_by ? `, likely out of date by about ${formatClock(card.stale_by, card.time_zone)}` : ''}`;

export function ShareCardDialog({ entityKeys, onClose }: { entityKeys: string[] | null; onClose: () => void }) {
  const { t } = useLanguage();
  return (
    <Dialog open={entityKeys !== null} onClose={onClose} title={t('A card that says when it expires')} subtitle={t('A copy cannot update itself, so this one states how long it can be trusted.')}>
      {entityKeys && <CardBody entityKeys={entityKeys} />}
    </Dialog>
  );
}
