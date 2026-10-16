import { describe, expect, it } from 'vitest';
import { claimValue, conflictLabel, formatMs, headline, highlight, hoursUntilBelow, memberBand, percent, rejectionLabel, shortSource } from './model';
import type { Claim, Stage } from './types';

const stage = (id: Stage['id'], status: Stage['status'], counts: Stage['counts'] = {}): Stage => ({ id, label: id, status, ms: 0, counts, detail: '' });

describe('pipeline words', () => {
  it('leads each stage with its own number and says plainly when a stage did not run', () => {
    expect(headline(stage('receive', 'done', { items: 1 }))).toBe('1 input');
    expect(headline(stage('receive', 'done', { items: 8 }))).toBe('8 inputs');
    expect(headline(stage('understand', 'skipped'))).toBe('not used');
    expect(headline(stage('understand', 'done', { gemini_calls: 3, from_cache: 1 }))).toBe('4 Gemini calls');
    expect(headline(stage('ledger', 'dry'))).toBe('dry run');
    expect(headline(stage('forecast', 'skipped'))).toBe('not run');
    expect(headline(stage('forecast', 'done', { forecasts: 1 }))).toBe('1 forecast');
    expect(headline(stage('compare', 'done', { time_mismatch: 4, direct_conflict: 2 }))).toBe('6 pairs');
    expect(headline(stage('judge', 'done', { items: 8, pdf_report: 1, audio: 1 }))).toBe('2 kinds');
  });

  it('writes durations a person can read', () => {
    expect(formatMs(0)).toBe('<1 ms');
    expect(formatMs(420)).toBe('420 ms');
    expect(formatMs(2500)).toBe('2.5 s');
    expect(formatMs(125000)).toBe('2 min 5 s');
    expect(formatMs(null)).toBe('–');
  });

  it('explains a comparison and marks a same-origin pair as not independent', () => {
    expect(conflictLabel('time_mismatch').serious).toBe(false);
    expect(conflictLabel('direct_conflict').serious).toBe(true);
    const copy = conflictLabel('time_mismatch (dependent)');
    expect(copy.title).toContain('same origin');
    expect(copy.meaning).toContain('not independent');
    expect(conflictLabel('something_new').title).toBe('something new');
  });

  it('turns rejection codes into plain reasons and keeps unknown codes readable', () => {
    expect(rejectionLabel('unknown_place')).toBe('A place this incident does not track');
    expect(rejectionLabel('some_new_reason')).toBe('some new reason');
  });

  it('shows a number with its unit and a state without underscores', () => {
    const claim = (value: number | string, unit: string | null): Claim => ({ place: 'p', entity_key: 'p', property: 'x', value, unit, observed_at: null, time_basis: 'unknown', assertion: 'observation', warnings: [], passage: null });
    expect(claimValue(claim(7.1, 'm'))).toBe('7.1 m');
    expect(claimValue(claim(20, 'count'))).toBe('20');
    expect(claimValue(claim('full_intake_paused', null))).toBe('full intake paused');
  });

  it('shortens a source name for display', () => {
    expect(shortSource('state-disaster-management-feed-sim-flood-rich-s42')).toBe('State Disaster Management Feed');
  });
});

describe('quotes that became claims', () => {
  it('marks only the sentences that became claims, literally', () => {
    const parts = highlight('The road is closed. The sky is grey.', ['The road is closed.']);
    expect(parts).toEqual([{ text: 'The road is closed.', hit: true }, { text: ' The sky is grey.', hit: false }]);
  });
  it('merges overlapping quotes, ignores quotes that are not there, and leaves plain text whole', () => {
    expect(highlight('abcdef', ['abc', 'bcd'])).toEqual([{ text: 'abcd', hit: true }, { text: 'ef', hit: false }]);
    expect(highlight('abc', ['zzz'])).toEqual([{ text: 'abc', hit: false }]);
    expect(highlight('abc', [''])).toEqual([{ text: 'abc', hit: false }]);
  });
});

describe('freshness curves', () => {
  it('finds the range of the three networks at each step', () => {
    expect(memberBand([[0.9, 0.5], [0.8, 0.6], [1, 0.4]])).toEqual({ lo: [0.8, 0.4], hi: [1, 0.6] });
    expect(memberBand([])).toBeNull();
  });
  it('says after how many hours a curve first drops below a level (a step is 15 minutes)', () => {
    expect(hoursUntilBelow([0.9, 0.8, 0.6, 0.4, 0.3])).toBe(0.75);
    expect(hoursUntilBelow([0.4])).toBe(0);
    expect(hoursUntilBelow([0.9, 0.8])).toBeNull();
  });
  it('writes a probability as a percentage', () => {
    expect(percent(0.825)).toBe('83%');
    expect(percent(null)).toBe('–');
  });
});
