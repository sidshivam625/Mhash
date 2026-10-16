import type { AssistantWidget } from '@/api/assistantApi';

export type AssistantTurn = {
  id: string; role: 'user' | 'assistant'; content: string; widgets: AssistantWidget[];
  facts: string[]; calls: string[]; mode: 'text' | 'voice';
};

const PREFIX = 'signal-assistant-v1:';
const MAX_TURNS = 40;

export function readAssistantTurns(scope: string): AssistantTurn[] {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(PREFIX + scope) ?? '[]');
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is AssistantTurn => item && typeof item === 'object' &&
      typeof item.id === 'string' && ['user', 'assistant'].includes(item.role) &&
      typeof item.content === 'string' && Array.isArray(item.widgets) &&
      Array.isArray(item.facts) && Array.isArray(item.calls) && ['text', 'voice'].includes(item.mode))
      .slice(-MAX_TURNS);
  } catch { return []; }
}

export function writeAssistantTurns(scope: string, turns: AssistantTurn[]): void {
  try { sessionStorage.setItem(PREFIX + scope, JSON.stringify(turns.slice(-MAX_TURNS))); }
  catch { /* Conversation remains available until the tab closes. */ }
}

export function clearAssistantTurns(scope?: string): void {
  try {
    if (scope) { sessionStorage.removeItem(PREFIX + scope); return; }
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(PREFIX)) sessionStorage.removeItem(key);
    }
  } catch { /* Storage may be unavailable. */ }
}
