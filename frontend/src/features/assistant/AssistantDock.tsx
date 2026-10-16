import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { useAssistantConversation } from '@/state/AssistantConversationContext';
import { useIncident } from '@/state/IncidentContext';
import { useSession } from '@/state/SessionContext';
import './assistant-dock.css';

/** Staff can keep a conversation open while moving between evidence, tasks, and analysis. */
export function AssistantDock() {
  const { pathname } = useLocation();
  const { role } = useSession();
  const { incident } = useIncident();
  const { turns, busy, error, entityKey, ask, voiceStatus, voiceAvailable, toggleVoice } = useAssistantConversation();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { setOpen(false); setQuestion(''); }, [role, incident?.incident_key]);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => { if (open) end.current?.scrollIntoView({ block: 'nearest' }); }, [turns.length, open]);
  if ((role !== 'analyst' && role !== 'responder') || !incident || pathname === '/assistant') return null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!question.trim() || busy) return;
    void ask(question);
    setQuestion('');
  }

  return <aside className="assistant-dock" aria-label="Evidence assistant">
    {open && <section className="assistant-dock__panel" id="assistant-dock-panel" aria-label="Assistant conversation">
      <header className="assistant-dock__header"><div><strong>Evidence assistant</strong><small>{incident.name}{entityKey ? ` · ${entityKey}` : ''}</small></div>
        <Button small variant="quiet" aria-label="Close assistant" onClick={() => setOpen(false)}>Close</Button></header>
      {voiceAvailable && <div className="assistant-dock__voice"><span role="status">{voiceStatus === 'speaking' ? 'Speaking · microphone open' : voiceStatus === 'live' ? 'Listening · microphone open' : voiceStatus === 'connecting' ? 'Connecting voice…' : 'Live voice is ready'}</span>
        <Button small variant={voiceStatus === 'idle' ? 'secondary' : 'danger'} onClick={() => void toggleVoice()}>
          {voiceStatus === 'idle' ? 'Start voice' : 'Stop voice'}</Button></div>}
      <div className="assistant-dock__history" aria-live="polite">
        {turns.length ? turns.slice(-8).map(turn => <div key={turn.id} className={`assistant-dock__turn assistant-dock__turn--${turn.role}`}>
          <span>{turn.role === 'user' ? 'You' : 'Assistant'}</span><p>{turn.content || (turn.widgets.length ? 'Visual evidence ready' : '…')}</p>
          {turn.widgets.length > 0 && <Link to="/assistant">View {turn.widgets.length} evidence widget{turn.widgets.length === 1 ? '' : 's'} →</Link>}
        </div>) : <p className="assistant-dock__empty">Ask about this incident, a place, or your field checks.</p>}
        <div ref={end} />
      </div>
      {error && <p className="assistant-dock__error" role="alert">{error}</p>}
      <form className="assistant-dock__form" onSubmit={submit}><label htmlFor="assistant-dock-question">Ask about the current evidence</label>
        <div><input ref={input} id="assistant-dock-question" className="input" value={question} onChange={event => setQuestion(event.target.value)} maxLength={500}
          placeholder="What needs checking?" /><Button type="submit" variant="primary" disabled={busy || !question.trim()}>{busy ? '…' : 'Ask'}</Button></div></form>
      <Link className="assistant-dock__full" to="/assistant" onClick={() => setOpen(false)}>Open full chat, voice and widgets →</Link>
    </section>}
    <Button className="assistant-dock__launcher" variant="primary" aria-expanded={open} aria-controls={open ? 'assistant-dock-panel' : undefined}
      onClick={() => setOpen(current => !current)}>{open ? 'Hide assistant' : voiceStatus === 'idle' ? `Ask assistant${turns.length ? ` · ${turns.length}` : ''}` : `Voice ${voiceStatus} · open assistant`}</Button>
  </aside>;
}
