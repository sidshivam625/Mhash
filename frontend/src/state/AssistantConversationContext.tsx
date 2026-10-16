import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { assistantApi, type AssistantWidget } from '@/api/assistantApi';
import type { VoiceEvent } from '@/api/types/public';
import { clearAssistantTurns, readAssistantTurns, writeAssistantTurns, type AssistantTurn } from '@/lib/assistantStorage';
import { startVoiceSession, type VoiceSession } from '@/lib/voiceSession';
import { useIncident } from './IncidentContext';
import { useLanguage } from './LanguageContext';
import { useSession } from './SessionContext';

interface Conversation {
  turns: AssistantTurn[];
  busy: boolean;
  error: string;
  entityKey: string;
  voiceStatus: 'idle' | 'connecting' | 'live' | 'speaking';
  voiceAvailable: boolean;
  toggleVoice: () => Promise<void>;
  setEntityKey: (key: string) => void;
  setError: (message: string) => void;
  ask: (text: string, selected?: string) => Promise<void>;
  appendVoice: (role: 'user' | 'assistant', text: string, widgets?: AssistantWidget[], facts?: string[], calls?: string[]) => void;
  resetVoiceTurn: () => void;
  clear: () => void;
}

const AssistantConversationContext = createContext<Conversation | null>(null);
const keepRecent = (turns: AssistantTurn[]) => turns.slice(-40);

function ScopedConversation({ scope, incidentKey, children }: { scope: string; incidentKey: string; children: ReactNode }) {
  const { bootstrap } = useSession();
  const { language } = useLanguage();
  const [turns, setTurns] = useState<AssistantTurn[]>(() => readAssistantTurns(scope));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [entityKey, setEntityKey] = useState('');
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'connecting' | 'live' | 'speaking'>('idle');
  const busyRef = useRef(false);
  const voice = useRef<VoiceSession | null>(null);
  const voiceAttempt = useRef(0);
  const voiceTurn = useRef<{ user: string | null; assistant: string | null }>({ user: null, assistant: null });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => {
    alive.current = false; voiceAttempt.current++; voice.current?.stop(); voice.current = null;
  }; }, []);
  useEffect(() => { writeAssistantTurns(scope, turns); }, [scope, turns]);

  async function ask(text: string, selected = entityKey): Promise<void> {
    const question = text.trim();
    if (!question || busyRef.current || !incidentKey) return;
    busyRef.current = true; setBusy(true); setError('');
    const recent = turns.slice(-4).map(turn => turn.content).filter(Boolean);
    setTurns(current => keepRecent([...current, { id: crypto.randomUUID(), role: 'user', content: question, widgets: [], facts: [], calls: [], mode: 'text' }]));
    try {
      const reply = await assistantApi.ask(incidentKey, question, { entity_key: selected || undefined, recent });
      if (alive.current) setTurns(current => keepRecent([...current, { id: crypto.randomUUID(), role: 'assistant', content: reply.answer,
        widgets: reply.widgets, facts: reply.facts, calls: reply.calls, mode: 'text' }]));
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : 'The assistant could not answer.');
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  }

  function appendVoice(role: 'user' | 'assistant', text: string, widgets: AssistantWidget[] = [], facts: string[] = [], calls: string[] = []) {
    voiceTurn.current[role] ??= crypto.randomUUID();
    const id = voiceTurn.current[role]!;
    setTurns(current => {
      const index = current.findIndex(turn => turn.id === id);
      if (index < 0) return keepRecent([...current, { id, role, content: text, widgets, facts, calls, mode: 'voice' }]);
      return current.map(turn => turn.id === id ? { ...turn, content: turn.content + text,
        widgets: [...turn.widgets, ...widgets], facts: [...new Set([...turn.facts, ...facts])],
        calls: [...new Set([...turn.calls, ...calls])] } : turn);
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
    if (voiceStatus !== 'idle') {
      voiceAttempt.current++; voice.current?.stop(); voice.current = null; setVoiceStatus('idle'); return;
    }
    setVoiceStatus('connecting'); setError('');
    const attempt = ++voiceAttempt.current;
    try {
      const session = await startVoiceSession({ incident: incidentKey, lang: language, staff: true, entityKey,
        onEvent: event => { if (attempt === voiceAttempt.current) onVoiceEvent(event); } });
      if (attempt !== voiceAttempt.current) session.stop();
      else voice.current = session;
    } catch (cause) {
      if (attempt === voiceAttempt.current) { setError(cause instanceof Error ? cause.message : 'Microphone could not start.'); setVoiceStatus('idle'); }
    }
  }

  function clear() { setTurns([]); setError(''); voiceTurn.current = { user: null, assistant: null }; clearAssistantTurns(scope); }
  const value: Conversation = { turns, busy, error, entityKey, voiceStatus, voiceAvailable: !!bootstrap.features?.voice,
    toggleVoice, setEntityKey, setError, ask, appendVoice,
    resetVoiceTurn: () => { voiceTurn.current = { user: null, assistant: null }; }, clear };
  return <AssistantConversationContext.Provider value={value}>{children}</AssistantConversationContext.Provider>;
}

export function AssistantConversationProvider({ children }: { children: ReactNode }) {
  const { role, user } = useSession();
  const { incident } = useIncident();
  const incidentKey = incident?.incident_key ?? '';
  const scope = `${role}:${user?.name ?? ''}:${incidentKey}`;
  return <ScopedConversation key={scope} scope={scope} incidentKey={incidentKey}>{children}</ScopedConversation>;
}

export function useAssistantConversation(): Conversation {
  const value = useContext(AssistantConversationContext);
  if (!value) throw new Error('useAssistantConversation requires AssistantConversationProvider');
  return value;
}
