import { beforeEach,describe,expect,it,vi } from 'vitest';
import { clearViews,readView,writeView } from './viewCache';

beforeEach(()=>{ clearViews(); vi.useRealTimers(); });

describe('viewCache',()=>{
  it('keeps a cutoff-bearing result for a warm reload and expires it',()=>{
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-16T08:00:00Z'));
    writeView('analyst:incident',{cutoff:'2026-10-16T07:59:59Z'});
    expect(readView<{cutoff:string}>('analyst:incident')?.cutoff).toBe('2026-10-16T07:59:59Z');
    vi.advanceTimersByTime(300_001);
    expect(readView('analyst:incident')).toBeNull();
  });
  it('clears tab-local evidence when the account changes',()=>{
    writeView('analyst:incident',{secret:'only here'});
    clearViews();
    expect(readView('analyst:incident')).toBeNull();
  });
});
