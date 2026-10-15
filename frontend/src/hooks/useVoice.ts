import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceEvent } from '@/api/types/public';
import { startVoiceSession, type VoiceSession } from '@/lib/voiceSession';

export type VoiceStatus = 'idle' | 'connecting' | 'live';
export interface TranscriptLine { role: 'user' | 'assistant'; text: string }

/** State for one voice conversation: transcript, the facts the server looked up, and any warning about an answer. */
export function useVoice(incident: string, language: string) {
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [facts, setFacts] = useState<string[]>([]);
  const [warning, setWarning] = useState('');
  const [error, setError] = useState('');
  const session = useRef<VoiceSession | null>(null);

  const onEvent = useCallback((event: VoiceEvent) => {
    switch (event.type) {
      case 'ready': setStatus('live'); break;
      case 'transcript':
        // Consecutive fragments from the same speaker form one line.
        setTranscript(lines => {
          const last = lines.at(-1);
          return last?.role === event.role ? [...lines.slice(0, -1), { role: event.role, text: last.text + event.text }] : [...lines, { role: event.role, text: event.text }];
        });
        break;
      case 'tool': setFacts(current => [...new Set([...current, ...event.lines])]); break;
      case 'flag': setWarning(event.message); break;
      case 'error': setError(event.message); break;
      case 'closed': session.current = null; setStatus('idle'); break;
      default: break;
    }
  }, []);

  const start = useCallback(async () => {
    setStatus('connecting'); setTranscript([]); setFacts([]); setWarning(''); setError('');
    try {
      session.current = await startVoiceSession({ incident, lang: language, onEvent });
    } catch (e) {
      setStatus('idle');
      setError(e instanceof Error ? e.message : 'Voice could not start.');
    }
  }, [incident, language, onEvent]);

  const stop = useCallback(() => session.current?.stop(), []);
  useEffect(() => () => session.current?.stop(), []);     // leaving the page ends the call

  return { status, transcript, facts, warning, error, start, stop };
}
