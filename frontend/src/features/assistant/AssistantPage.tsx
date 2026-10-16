import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { assistantApi, type AssistantWidget } from '@/api/assistantApi';
import type { VoiceEvent } from '@/api/types/public';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { useOverview } from '@/hooks/useOverview';
import { startVoiceSession, type VoiceSession } from '@/lib/voiceSession';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useLanguage } from '@/state/LanguageContext';
import { useSession } from '@/state/SessionContext';
import { WidgetRenderer } from './WidgetRenderer';
import './assistant.css';

type Turn = { id: string; role: 'user' | 'assistant'; content: string; widgets: AssistantWidget[]; facts: string[]; calls: string[]; mode: 'text' | 'voice' };
const suggestions = {
  analyst: ['Show the evidence network', 'What needs checking?', 'Which reports disagree?', 'Where are source gaps?', 'Show the model context for this place.'],
  responder: ['Show the evidence network', 'What are my field checks?', 'What do we know about this place?', 'Why does this place need checking?']
};

export function AssistantPage() {
  const { incident_key } = useRequiredIncident();
  const { bootstrap, role } = useSession();
  const { language } = useLanguage();
  const overview = useOverview();
  const [entityKey, setEntityKey] = useState('');
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'connecting' | 'live' | 'speaking'>('idle');
  const voice = useRef<VoiceSession | null>(null);
  const voiceAttempt = useRef(0);
  const voiceTurn = useRef<{ user: string | null; assistant: string | null }>({ user: null, assistant: null });
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => { voiceAttempt.current++; voice.current?.stop(); voice.current = null; }, [incident_key]);
  useEffect(() => { setTurns([]); setEntityKey(''); setError(''); }, [incident_key]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'nearest' }); }, [turns.length]);

  async function ask(text: string, selected = entityKey) {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true); setError(''); setQuestion('');
    const recent = turns.slice(-4).map(turn => turn.content).filter(Boolean);
    setTurns(current => [...current, { id: crypto.randomUUID(), role: 'user', content: q, widgets: [], facts: [], calls: [], mode: 'text' }]);
    try {
      const reply = await assistantApi.ask(incident_key, q, { entity_key: selected || undefined, recent });
      setTurns(current => [...current, { id: crypto.randomUUID(), role: 'assistant', content: reply.answer, widgets: reply.widgets, facts: reply.facts, calls: reply.calls, mode: 'text' }]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The assistant could not answer.'); }
    finally { setBusy(false); }
  }

  function appendVoice(role: 'user' | 'assistant', text: string, widgets: AssistantWidget[] = [], facts: string[] = [], calls: string[] = []) {
    voiceTurn.current[role] ??= crypto.randomUUID();
    const id = voiceTurn.current[role]!;
    setTurns(current => {
      const index = current.findIndex(turn => turn.id === id);
      if (index < 0) return [...current, { id, role, content: text, widgets, facts, calls, mode: 'voice' }];
      return current.map(turn => turn.id === id ? { ...turn, content: turn.content + text,
        widgets: [...turn.widgets, ...widgets], facts: [...new Set([...turn.facts, ...facts])], calls: [...new Set([...turn.calls, ...calls])] } : turn);
    });
  }

  function onVoiceEvent(event: VoiceEvent) {
    if (event.type === 'ready') { setVoiceStatus('live'); return; }
    if (event.type === 'closed') { setVoiceStatus('idle'); voice.current = null; return; }
    if (event.type === 'playback') { setVoiceStatus(event.active ? 'speaking' : 'live'); return; }
    if (event.type === 'error' || event.type === 'flag') { setError(event.message); return; }
    if (event.type === 'transcript') { appendVoice(event.role, event.text); return; }
    if (event.type === 'tool') { appendVoice('assistant', '', event.widgets ?? [], event.lines, [event.name]); return; }
    if (event.type === 'turn') voiceTurn.current = { user: null, assistant: null };
  }

  async function toggleVoice() {
    if (voiceStatus !== 'idle') { voiceAttempt.current++; voice.current?.stop(); voice.current = null; setVoiceStatus('idle'); return; }
    setVoiceStatus('connecting'); setError('');
    const attempt = ++voiceAttempt.current;
    try {
      const session = await startVoiceSession({ incident: incident_key, lang: language, staff: true, entityKey,
        onEvent: event => { if (attempt === voiceAttempt.current) onVoiceEvent(event); } });
      if (attempt !== voiceAttempt.current) session.stop();
      else voice.current = session;
    } catch (cause) { if (attempt === voiceAttempt.current) { setError(cause instanceof Error ? cause.message : 'Microphone could not start.'); setVoiceStatus('idle'); } }
  }

  function submit(event: FormEvent) { event.preventDefault(); void ask(question); }
  if (role !== 'analyst' && role !== 'responder') return <Notice tone="warn">Sign in as an analyst or responder to use this workspace.</Notice>;
  return <div className="stack stack--lg assistant-page">
    <PageHeader eyebrow="EVIDENCE ASSISTANT" title={role === 'analyst' ? 'Investigate with the assistant' : 'Understand your field checks'}
      subtitle="Ask by text or speak naturally. Evidence, network, model and task widgets appear with the answer."
      actions={<Link to="/graph">Open evidence network →</Link>} />
    <Panel className="assistant-conversation" title="Conversation" subtitle={`Incident: ${overview.data?.incident.name ?? incident_key}`} actions={<>
      <Button small variant="quiet" onClick={() => { setTurns([]); voiceTurn.current = { user: null, assistant: null }; }} disabled={!turns.length}>Clear chat</Button>
      {bootstrap.features?.voice &&
      <Button variant={voiceStatus === 'idle' ? 'secondary' : 'danger'} onClick={() => void toggleVoice()}>
        {voiceStatus === 'idle' ? 'Start live voice' : voiceStatus === 'connecting' ? 'Connecting…' : 'Stop live voice'}
      </Button>}</>}>
      <div className="assistant-workspace">
        <div className="assistant-controls"><label htmlFor="assistant-place">Focus place</label>
          <select id="assistant-place" className="select" value={entityKey} onChange={event => setEntityKey(event.target.value)}>
            <option value="">Whole incident</option>{overview.data?.entities.map(entity => <option key={entity.entity_key} value={entity.entity_key}>{entity.name}</option>)}
          </select><span className="hint">The selection stays in context for text questions and is sent when voice starts.</span></div>
        {overview.error && <Notice tone="warn">The place list could not load. You can still ask about the incident.</Notice>}
        <div className={`assistant-voice assistant-voice--${voiceStatus}`} role="status">
          <span className="assistant-voice-dot" aria-hidden="true" /><span>{voiceStatus === 'speaking' ? 'Gemini is speaking · microphone remains open' : voiceStatus === 'live' ? 'Listening · speak naturally or type below' : voiceStatus === 'connecting' ? 'Connecting live voice…' : 'Text is ready · start voice for a two-way conversation'}</span>
          {(voiceStatus === 'live' || voiceStatus === 'speaking') && <span className="assistant-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="assistant-scroll">{turns.length ? <ol className="assistant-turns" aria-label="Conversation">{turns.map(turn => <li key={turn.id} className={`assistant-turn assistant-turn--${turn.role}`}>
          <p className="assistant-turn-label">{turn.role === 'user' ? 'You' : 'Evidence assistant'} · {turn.mode}</p>
          {turn.calls.length > 0 && <div className="assistant-tool-chips" aria-label="Functions used">{turn.calls.map(call => <span key={call}>{call.replaceAll('_', ' ')}</span>)}</div>}
          {turn.content && <p>{turn.content}</p>}
          {turn.widgets.map((widget, index) => <WidgetRenderer key={`${widget.type}:${index}`} widget={widget} onAsk={(text, selected) => {
            if (selected) setEntityKey(selected);
            void ask(text, selected ?? entityKey);
          }} />)}
          {turn.role === 'assistant' && turn.facts.length > 0 && <details><summary>Evidence facts used</summary><ul>{turn.facts.map((fact, index) => <li key={index}>{fact}</li>)}</ul></details>}
        </li>)}</ol> : <div className="assistant-starter"><p>Start with a question about evidence, a place or a field check.</p>
          <div className="row">{suggestions[role].filter(text => entityKey || !text.includes('this place')).map(text => <Button key={text} small variant="quiet" onClick={() => void ask(text)}>{text}</Button>)}</div></div>}
          <div ref={endRef} /></div>
        <form className="assistant-form" onSubmit={submit}><label htmlFor="assistant-question">Ask about the current evidence</label>
          <div className="row"><input id="assistant-question" className="input" value={question} onChange={event => setQuestion(event.target.value)} maxLength={500}
            placeholder={role === 'analyst' ? 'Why does this place need reconfirmation?' : 'What exactly should I check?'} />
            <Button type="submit" variant="primary" disabled={busy || !question.trim()}>{busy ? 'Checking…' : 'Ask'}</Button></div></form>
      </div>
    </Panel>
  </div>;
}
