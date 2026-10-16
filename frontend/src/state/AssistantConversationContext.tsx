import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { assistantApi, type AssistantWidget } from '@/api/assistantApi';
import { clearAssistantTurns, readAssistantTurns, writeAssistantTurns, type AssistantTurn } from '@/lib/assistantStorage';
import { useIncident } from './IncidentContext';
import { useSession } from './SessionContext';

interface Conversation {
  turns: AssistantTurn[];
  busy: boolean;
  error: string;
  entityKey: string;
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
  const [turns, setTurns] = useState<AssistantTurn[]>(() => readAssistantTurns(scope));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [entityKey, setEntityKey] = useState('');
  const busyRef = useRef(false);
  const voiceTurn = useRef<{ user: string | null; assistant: string | null }>({ user: null, assistant: null });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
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

  function clear() { setTurns([]); setError(''); voiceTurn.current = { user: null, assistant: null }; clearAssistantTurns(scope); }
  const value: Conversation = { turns, busy, error, entityKey, setEntityKey, setError, ask, appendVoice,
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
