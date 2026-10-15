import { createHash } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (message, status = 400) => { throw new HttpError(status, message); };
export function object(input, allowed, required = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Expected an object.');
  const extras = Object.keys(input).filter(k => !allowed.includes(k));
  if (extras.length) fail(`Unsupported fields: ${extras.join(', ')}`);
  for (const k of required) if (!(k in input)) fail(`Missing ${k}.`);
  return input;
}
export function str(value, name, max = 500, optional = false) {
  if (optional && (value === undefined || value === '')) return '';
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(`${name} must be text (1–${max} characters).`);
  return value.trim();
}
export const hash = value => createHash('sha256').update(value).digest('hex');
export function instant(value, name = 'Observation time') {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) {
    fail(`${name} needs an ISO timestamp with a timezone, or an empty value for unknown.`);
  }
  const [year,month,day]=value.slice(0,10).split('-').map(Number);
  if(new Date(Date.UTC(year,month-1,day)).toISOString().slice(0,10)!==value.slice(0,10)) fail(`${name} has an invalid calendar date.`);
  return new Date(value).toISOString();
}
export function observation(input) {
  object(input, ['client_id','entity_key','variable_key','value','observed_at','scope_key','note','unit_key'], ['client_id','entity_key','variable_key','value','observed_at']);
  const value = input.value;
  if (!['string','number'].includes(typeof value) || (typeof value === 'number' && !Number.isFinite(value))) fail('Value must be text or a finite number.');
  if (typeof value === 'string' && value.length > 500) fail('Value is too long.');
  return {
    client_id: str(input.client_id,'Submission identifier',100),
    entity_key: str(input.entity_key,'Place',127), variable_key: str(input.variable_key,'Property',127),
    value, observed_at: instant(input.observed_at), scope_key: str(input.scope_key,'Scope',256,true),
    note: str(input.note,'Note',2000,true), unit_key: str(input.unit_key,'Unit',40,true)
  };
}

// RFC-style quoted fields, including embedded newlines; strictly bounded, never executable.
export function parseCsv(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 256 * 1024) fail('CSV must be at most 256 KiB.');
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], field = '', quoted = false, closed = false;
  function cell() { row.push(field); field = ''; closed = false; if (row.length > 64) fail('CSV has too many columns.'); }
  function line() { cell(); if (row.some(v => v !== '')) rows.push(row); row = []; if (rows.length > 501) fail('CSV supports at most 500 data rows.'); }
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i+1] === '"') { field += '"'; i++; }
      else if (c === '"') { quoted = false; closed = true; }
      else field += c;
    } else if (c === ',') cell();
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i+1] === '\n') i++; line(); }
    else if (c === '"' && !field && !closed) quoted = true;
    else { if (closed || c === '"') fail('Malformed CSV quoting.'); field += c; }
    if (field.length > 8000) fail('CSV field exceeds 8,000 characters.');
  }
  if (quoted) fail('Unclosed CSV quote.');
  if (field || row.length || closed) line();
  if (rows.length < 2) fail('CSV needs a header and at least one data row.');
  const headers = rows.shift().map(v => v.trim());
  if (headers.some(v => !v) || new Set(headers).size !== headers.length) fail('CSV headers must be nonempty and unique.');
  if (rows.some(r => r.length !== headers.length)) fail('CSV rows must match the header width.');
  return { headers, rows };
}
export function mapCsv(csv, mapping = {}) {
  const parsed = parseCsv(csv);
  const keys = ['entity_key','variable_key','value','observed_at','scope_key','unit_key','record_key'];
  object(mapping, keys);
  const effective = Object.fromEntries(keys.map(k => [k, mapping[k] ?? k]));
  for (const k of ['entity_key','variable_key','value','observed_at','record_key']) {
    if (!parsed.headers.includes(effective[k])) fail(`Map a CSV column to ${k}.`);
  }
  return parsed.rows.map((r, i) => {
    const get = k => r[parsed.headers.indexOf(effective[k])] ?? '';
    return { row: i + 2, entity_key: get('entity_key'), variable_key: get('variable_key'), value: get('value'),
      observed_at: get('observed_at'), scope_key: get('scope_key'), unit_key: get('unit_key'), record_key: get('record_key') };
  });
}
