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
  if (!lines.length) return null;
  return (
    <details open>
      <summary>The facts it used</summary>
      <ul className="plain-list">{lines.map(line => <li key={line}>{line}</li>)}</ul>
    </details>
  );
}

function VoiceControls({ incident }: { incident: string }) {
  const { language } = useLanguage();
  const voice = useVoice(incident, language);
  const live = voice.status !== 'idle';
  return (
    <div className="stack">
      <div>
        <Button variant={live ? 'danger' : 'secondary'} onClick={live ? voice.stop : voice.start} disabled={voice.status === 'connecting'}>
          {live ? <><Square size={14} aria-hidden /> Stop</> : <><Mic size={14} aria-hidden /> Talk</>}
        </Button>
      </div>
      {voice.status === 'connecting' && <p className="hint">Connecting…</p>}
      {voice.status === 'live' && <p className="hint">Listening. Speak your question.</p>}
      {voice.warning && <Notice tone="error">{voice.warning}</Notice>}
      {voice.error && <Notice tone="error">{voice.error}</Notice>}
      <ul className="transcript">
        {voice.transcript.map((line, i) => <li key={i} className={`transcript__${line.role}`}>{line.role === 'user' ? 'You: ' : ''}{line.text}</li>)}
      </ul>
      <Facts lines={voice.facts} />
    </div>
  );
}

export function AskPanel({ features }: { features: Features }) {
  const { incident_key } = useRequiredIncident();
  const { language } = useLanguage();
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<AskResult | null>(null);
  const [error, setError] = useState('');

  async function ask(event: FormEvent) {
    event.preventDefault();
    if (!question.trim()) return;
    setBusy(true); setError('');
    try { setAnswer(await publicApi.ask(incident_key, question, language)); }
    catch (e) { setAnswer(null); setError(e instanceof Error ? e.message : 'Could not answer.'); }
    finally { setBusy(false); }
  }

  const modelAnswers = features.ai.connected && features.ai.public_content;
  return (
    <Panel eyebrow="ASK" title="Ask a question, in your language">
      <div className="stack">
        <p className="hint">
          {modelAnswers
            ? 'Answers come only from the evidence. The facts used are always shown.'
            : 'No AI service is connected here, so questions are answered from the evidence by simple rules, in English.'}
        </p>
        <form className="row" onSubmit={ask}>
          <input className="input grow" maxLength={500} value={question} onChange={e => setQuestion(e.target.value)} placeholder="Ask in your own language…" aria-label="Your question" />
          <Button type="submit" variant="primary" disabled={busy || !question.trim()}>{busy ? 'Looking…' : 'Ask'}</Button>
        </form>
        {error && <Notice tone="error">{error}</Notice>}
        {answer && (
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
