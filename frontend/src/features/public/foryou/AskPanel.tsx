// askInMyLanguage: type or speak a question. The model may only call five read-only lookups on the server, and the
// facts it used are always shown, because a spoken answer cannot be checked before it is heard.
import { useState, type FormEvent } from 'react';
import { Mic, Square } from 'lucide-react';
import { publicApi } from '@/api/publicApi';
import type { AskResult, Features } from '@/api/types/public';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Panel } from '@/components/ui/Panel';
import { useVoice } from '@/hooks/useVoice';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useLanguage } from '@/state/LanguageContext';
import { TranslationNote } from './TranslationNote';

function Facts({ lines }: { lines: string[] }) {
  const { t } = useLanguage();
  if (!lines.length) return null;
  return (
    <details open>
      <summary>{t('The facts it used')}</summary>
      <ul className="plain-list">{lines.map(line => <li key={line}>{line}</li>)}</ul>
    </details>
  );
}

function VoiceControls({ incident }: { incident: string }) {
  const { language, t } = useLanguage();
  const voice = useVoice(incident, language);
  const live = voice.status !== 'idle';
  return (
    <div className="stack">
      <div>
        <Button variant={live ? 'danger' : 'secondary'} onClick={live ? voice.stop : voice.start} disabled={voice.status === 'connecting'}>
          {live ? <><Square size={14} aria-hidden /> {t('Stop')}</> : <><Mic size={14} aria-hidden /> {t('Talk')}</>}
        </Button>
      </div>
      {voice.status === 'connecting' && <p className="hint">{t('Connecting…')}</p>}
      {voice.status === 'live' && <p className="hint">{t('Listening. Speak your question.')}</p>}
      {voice.warning && <Notice tone="error">{voice.warning}</Notice>}
      {voice.error && <Notice tone="error">{voice.error}</Notice>}
      <ul className="transcript">
        {voice.transcript.map((line, i) => <li key={i} className={`transcript__${line.role}`}>{line.role === 'user' ? t('You: ') : ''}{line.text}</li>)}
      </ul>
      <Facts lines={voice.facts} />
    </div>
  );
}

export function AskPanel({ features }: { features: Features }) {
  const { incident_key } = useRequiredIncident();
  const { language, t } = useLanguage();
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<AskResult | null>(null);
  const [error, setError] = useState('');

  async function submit(text: string) {
    if (!text.trim()) return;
    setBusy(true); setError('');
    try { setAnswer(await publicApi.ask(incident_key, text, language)); }
    catch (e) { setAnswer(null); setError(e instanceof Error ? e.message : t('Could not answer.')); }
    finally { setBusy(false); }
  }
  const ask = (event: FormEvent) => { event.preventDefault(); void submit(question); };

  const modelAnswers = features.ai.connected && features.ai.public_content;
  return (
    <Panel eyebrow={t('ASK')} title={t('Ask a question, in your language')}>
      <div className="stack">
        <p className="hint">
          {modelAnswers
            ? t('Answers come only from the evidence. The facts used are always shown.')
            : t('No AI service is connected here, so questions are answered from the evidence by simple rules, in English.')}
        </p>
        <form className="row" onSubmit={ask}>
          <input className="input grow" maxLength={500} value={question} onChange={e => setQuestion(e.target.value)} placeholder={t('Ask in your own language…')} aria-label={t('Your question')} />
          <Button type="submit" variant="primary" disabled={busy || !question.trim()}>{t(busy ? 'Looking…' : 'Ask')}</Button>
        </form>
        {error && <Notice tone="error">{error}</Notice>}
        {answer?.unsupported && (
          <div className="stack">
            {/* The server's own words, which also say what can be asked. Chips ask a supported question in one tap. */}
            <Notice tone="info">{answer.answer}</Notice>
            {answer.suggestions && answer.suggestions.length > 0 && (
              <div className="row">
                {answer.suggestions.map(s => <button key={s} type="button" className="btn btn--sm" disabled={busy} onClick={() => { setQuestion(s); void submit(s); }}>{s}</button>)}
              </div>
            )}
          </div>
        )}
        {answer && !answer.unsupported && (
          <div className="stack">
            <p className="lede">{answer.answer}</p>
            <TranslationNote translated={answer.translated} />
            <Facts lines={answer.lines} />
          </div>
        )}
        {features.voice && <VoiceControls incident={incident_key} />}
      </div>
    </Panel>
  );
}
