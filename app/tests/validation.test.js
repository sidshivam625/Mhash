import test from 'node:test';
import assert from 'node:assert/strict';
import { observation, parseCsv, mapCsv, instant } from '../validation.js';

const valid={client_id:'device-001',entity_key:'road-r12',variable_key:'accessibility',value:'blocked',observed_at:'2026-10-14T04:55:00Z'};
test('structured observation preserves unknown observation time',()=>{
  assert.equal(observation({...valid,observed_at:null}).observed_at,null);
});
test('public schema rejects trusted metadata rather than ignoring it',()=>{
  for(const key of ['role','data_mode','received_at','verified_origin_id','review_state','probability_current_state'])assert.throws(()=>observation({...valid,[key]:'forged'}),/Unsupported fields/);
});
test('nonfinite and object values are rejected',()=>{
  for(const value of [NaN,Infinity,{},[],null])assert.throws(()=>observation({...valid,value}));
});
test('observation timestamps require explicit timezone',()=>{
  assert.throws(()=>instant('2026-10-14T10:25:00'),/timezone/);
  assert.equal(instant('2026-10-14T10:25:00+05:30'),'2026-10-14T04:55:00.000Z');
  assert.throws(()=>instant('2026-02-31T10:25:00Z'),/calendar date/);
});
test('CSV parser preserves commas, escaped quotes and embedded newlines',()=>{
  assert.deepEqual(parseCsv('a,b\r\n"x,y","a""b\nc"\r\n'),{headers:['a','b'],rows:[['x,y','a"b\nc']]});
});
test('malformed CSV and ambiguous headers fail closed',()=>{
  for(const csv of ['a,a\nx,y','a,b\nx','a,b\n"unfinished,y','a,b\n"x"z,y'])assert.throws(()=>parseCsv(csv));
});
test('CSV supports an explicit semantic mapping',()=>{
  const rows=mapCsv('id,place,property,reading,when\n001,road-r12,accessibility,open,',{
    record_key:'id',entity_key:'place',variable_key:'property',value:'reading',observed_at:'when'});
  assert.equal(rows[0].observed_at,'');assert.equal(rows[0].record_key,'001');
});
test('CSV parser bounds bytes, rows, columns and field lengths',()=>{
  assert.throws(()=>parseCsv('x'.repeat(256*1024+1)),/256 KiB/);
  assert.throws(()=>parseCsv('a\n'+Array(501).fill('x').join('\n')),/500 data rows/);
  assert.throws(()=>parseCsv(Array(65).fill('x').join(',')+'\ny'),/columns/);
  assert.throws(()=>parseCsv('a\n'+'x'.repeat(8001)),/8,000/);
});
