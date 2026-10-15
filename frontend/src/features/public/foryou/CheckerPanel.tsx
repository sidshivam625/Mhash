// rumorCheck: "I got this forward. Is it still true?" We never rule on truth. We say how a message compares with the
// reports we hold, whether its wording copies one of them, and, if it is one of our own cards, what changed since.
import { useRef, useState } from 'react';
import { publicApi } from '@/api/publicApi';
import type { Features, RumorResult, Verdict } from '@/api/types/public';
import { Badge, type Tone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Notice } from '@/components/ui/Notice';
import { Panel } from '@/components/ui/Panel';
import { fileToBase64, MAX_SCREENSHOT_BYTES, scanCardCode } from '@/lib/files';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useLanguage } from '@/state/LanguageContext';
import { TranslationNote } from './TranslationNote';

const VERDICT: Record<Verdict, { label: string; tone: Tone }> = {
  matches_latest: { label: 'Matches our newest report', tone: 'ok' },
  matches_but_stale: { label: 'Matches an out-of-date report', tone: 'warn' },
  outdated: { label: 'Was true earlier, has changed', tone: 'bad' },
  conflicts: { label: 'Conflicts with our reports', tone: 'bad' },
  newer_than_ours: { label: 'Claims to be newer than ours', tone: 'info' },
  unreviewed_report: { label: 'Only in unreviewed reports', tone: 'info' },
  no_evidence: { label: 'We have nothing on this', tone: 'neutral' },
  not_understood: { label: 'Could not be matched', tone: 'neutral' }
};

function Result({ result }: { result: RumorResult }) {
  const { t } = useLanguage();
  return (
    <div className="stack">
      <p className="lede">{result.headline}</p>
      {result.own_card && (
        <Notice tone="info" title={t('This is a card we made')}>
          <ul className="plain-list">{result.own_card.changed.map(change => <li key={change.id}>{change.text}</li>)}</ul>
        </Notice>
      )}
      <ul className="verdict-list">
        {result.claims.map((claim, i) => (
          <li key={i}>
            <Badge tone={VERDICT[claim.verdict].tone} small>{t(VERDICT[claim.verdict].label as Parameters<typeof t>[0])}</Badge>
            {claim.quote && <blockquote>“{claim.quote}”</blockquote>}
            <p>{claim.explanation}</p>
          </li>
        ))}
      </ul>
      {result.copies.map(copy => (
        <p key={`${copy.source}-${copy.observed_end}`} className="hint">
          The wording is {Math.round(copy.similarity * 100)}% the same as a report we hold from {copy.source}
          {copy.observed_end_text ? ` (${copy.observed_end_text})` : ''}. Repeating a report is not independent confirmation.
        </p>
      ))}
      <p className="hint">
        {result.extraction === 'rules' ? 'Read with simple rules (English only).'
          : result.extraction === 'ai' ? 'Read with an AI model; the comparison itself is ordinary code.' : result.note}
      </p>
      <TranslationNote translated={result.translated} />
    </div>
  );
}

export function CheckerPanel({ features }: { features: Features }) {
  const { incident_key } = useRequiredIncident();
  const { language, t } = useLanguage();
  const fileInput = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<RumorResult | null>(null);

  async function check() {
    setBusy(true); setError('');
    try {
      const file = fileInput.current?.files?.[0];
      if (file && file.size > MAX_SCREENSHOT_BYTES) throw new Error(t('Use a screenshot under 3 MB.'));
      setResult(await publicApi.rumorCheck(incident_key, {
        text: text || undefined, lang: language,
        ...(file ? { card_code: await scanCardCode(file), image: { mime: file.type, data: await fileToBase64(file) } } : {})
      }));
    } catch (e) { setResult(null); setError(e instanceof Error ? e.message : t('Could not check that.')); }
    finally { setBusy(false); }
  }

  return (
    <Panel eyebrow={t('CHECK A MESSAGE')} title={t('Got a forward? See how it compares.')}>
      <div className="stack">
        <p className="hint">{t('We compare it with our reports. We do not say whether anyone is lying. If it is one of our own cards, we say what has changed since.')}</p>
        <Field label={t('Message')}><textarea className="textarea" rows={4} maxLength={4000} value={text} onChange={e => setText(e.target.value)} placeholder={t('Paste the forwarded message here…')} /></Field>
        {features.screenshots
          ? <Field label={t('Or a screenshot')}><input ref={fileInput} className="input" type="file" accept="image/png,image/jpeg,image/webp" /></Field>
          : <p className="hint">{t('Screenshots need the AI service, which is not enabled for public content here. Paste the text instead.')}</p>}
        <div><Button variant="primary" onClick={check} disabled={busy}>{t(busy ? 'Checking…' : 'Check it')}</Button></div>
        {error && <Notice tone="error">{error}</Notice>}
        {result && <Result result={result} />}
      </div>
    </Panel>
  );
}
