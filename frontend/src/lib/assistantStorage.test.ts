import { beforeEach, describe, expect, it } from 'vitest';
import { clearAssistantTurns, readAssistantTurns, writeAssistantTurns, type AssistantTurn } from './assistantStorage';

const turn: AssistantTurn = { id: 'one', role: 'assistant', content: 'Evidence is old.', widgets: [], facts: ['received yesterday'], calls: ['get_evidence'], mode: 'text' };
beforeEach(() => clearAssistantTurns());

describe('assistant conversation storage', () => {
  it('restores turns only for the selected role and incident', () => {
    writeAssistantTurns('analyst:demo:storm', [turn]);
    expect(readAssistantTurns('analyst:demo:storm')).toEqual([turn]);
    expect(readAssistantTurns('responder:demo:storm')).toEqual([]);
    expect(readAssistantTurns('analyst:demo:flood')).toEqual([]);
  });
  it('bounds and clears stored history', () => {
    writeAssistantTurns('analyst:demo:storm', Array.from({ length: 45 }, (_, index) => ({ ...turn, id: String(index) })));
    expect(readAssistantTurns('analyst:demo:storm')).toHaveLength(40);
    expect(readAssistantTurns('analyst:demo:storm')[0]?.id).toBe('5');
    clearAssistantTurns();
    expect(readAssistantTurns('analyst:demo:storm')).toEqual([]);
  });
});
