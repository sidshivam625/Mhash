const $=s=>document.querySelector(s);
const state={boot:null,data:null,view:'overview',filter:'all',search:'',asOf:null,incident:null,importJob:null,request:0};
const labels={recent:'Recent observation',stale:'Needs reconfirmation',missing:'No observation',unconfirmed:'Awaiting review',unknown_time:'Time unknown',no_rule:'No freshness rule',disagreement:'Reports disagree',possible_state_change:'Possible state change'};
const titles={overview:['Your area, right now.','See what was reported. Understand what needs another look.'],evidence:['Every report has a history.','Explore observation times, delivery delays, and the original evidence.'],imports:['Bring the evidence together.','Preview a CSV, check its meaning, then commit a traceable import.'],review:['Give uncertainty a second look.','Review observations without rewriting their history.'],sources:['A working feed can still be stale.','Collection status and observation freshness are different signals.'],field:['Your field notebook.','Record what you observed. Preserve when you observed it.']};
function node(tag,attrs={},children=[]) {
  const e=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)) {
    if(k==='class') e.className=v;
    else if(k==='text') e.textContent=v;
    else if(k.startsWith('on')) e.addEventListener(k.slice(2).toLowerCase(),v);
    else if(v!==undefined && v!==null) e.setAttribute(k,v);
  }
  for(const child of [].concat(children)) if(child!==null && child!==undefined)e.append(typeof child==='string'?document.createTextNode(child):child);
  return e;
}
function svg(tag,attrs={}) {const e=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const[k,v]of Object.entries(attrs))e.setAttribute(k,v);return e;}
function fmt(value){return value?new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'Unknown';}
function duration(s){if(s===null || s===undefined)return 'Unknown';if(s<60)return `${Math.max(0,Math.round(s))} seconds`;if(s<3600)return `${Math.floor(s/60)} min`;if(s<86400)return `${Math.floor(s/3600)} hr`;return `${Math.floor(s/86400)} days`;}
function property(key){return state.boot?.variables.find(v=>v.variable_key===key)?.display_name??key.replaceAll('_',' ');}
function valueOf(c){const unit=state.boot?.units.find(u=>u.unit_key===c?.unit_key)?.symbol??c?.unit_key;return c?(c.value_text?.replaceAll('_',' ')??`${c.value_num}${unit?' '+unit:''}`):'No confirmed observation';}
function localInput(value){const d=new Date(value);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19);}
function pill(text,kind){return node('span',{class:`pill ${kind}`,text});}
function empty(text){return node('div',{class:'empty',text});}
function notice(text){$('#notice').textContent=text;$('#notice').hidden=false;}
function error(text){$('#error').textContent=text;$('#error').hidden=false;}
async function api(url,body){
  let r;
  try{r=await fetch(url,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});}catch(e){e.offline=true;throw e;}
  const result=await r.json();if(!r.ok){const e=new Error(result.error??'Request failed.');e.status=r.status;throw e;}return result;
}
const endpoint=action=>`/api/incidents/${encodeURIComponent(state.incident)}/${action}`;
function renderIdentity(){
  const user=state.boot.user;
  $('#workspace-name').textContent=user?`${user.name} · ${user.role}`:'Community';
  $('#logout').hidden=!user;$('#save-draft').hidden=user?.role!=='responder';
  for(const el of document.querySelectorAll('[data-role]'))el.hidden=el.dataset.role!==user?.role;
  $('#new-report').textContent=user?.role==='responder'?'＋ Record a field observation':'＋ Share an observation';
}
async function bootstrap(){
  state.boot=await api('/api/bootstrap');renderIdentity();
  const select=$('#incident');select.replaceChildren();
  for(const i of state.boot.incidents)select.append(node('option',{value:i.incident_key,text:i.name}));
  if(state.boot.user?.role!=='analyst')state.asOf=null;
  if(!state.boot.incidents.length){state.data=null;state.incident=null;$('#replay-controls').hidden=true;$('#new-report').disabled=true;$('#content').replaceChildren(empty('No accessible incidents. Register an incident and its ingestion channels to begin.'));return;}
  if(!state.boot.incidents.some(i=>i.incident_key===state.incident))state.incident=state.boot.incidents[0].incident_key;
  select.value=state.incident;
  await load();
}
async function load(){
  const request=++state.request;$('#error').hidden=true;
  try{
    const data=await api(endpoint('overview')+(state.asOf?`?as_of=${encodeURIComponent(state.asOf)}`:''));
    if(request!==state.request)return;state.data=data;
    $('#mode').textContent=data.incident.data_mode==='synthetic'?'Fictional scenario':data.incident.data_mode==='archive'?'Historical availability':'Live evidence';
    $('#cutoff').textContent=`As of ${fmt(data.cutoff)}`;
    const range=data.replay_range;
    if(range){$('#replay').min=localInput(range.first_known_at);$('#replay').max=localInput(range.server_now);$('#replay').value=localInput(data.cutoff);}
    const channel=state.boot.user?.role==='responder'?'responder':'public';
    $('#new-report').disabled=data.incident.data_mode==='archive'||!data.channels.includes(channel)||!data.submission_fields.length;
    $('#updated').textContent=`Assessment cutoff: ${fmt(data.cutoff)}`;
    if(data.truncated)notice('Showing a bounded window (up to 1,000 claims and 100 property groups). Counts describe the visible window.');
    render();
  }catch(e){error(e.message);if(!state.data)$('#content').replaceChildren(empty('The database is unavailable. Check migrations, fixtures and service credentials.'));}
}
function switchView(view){state.view=view;state.filter='all';if(view!=='evidence'&&state.asOf){state.asOf=null;load();}else render();}
function render(){
  if(!state.data)return;
  $('#replay-controls').hidden=state.view!=='evidence'||!state.data.replay_range||state.boot.user?.role!=='analyst';
  for(const b of document.querySelectorAll('[data-view]'))b.classList.toggle('selected',b.dataset.view===state.view);
  const [title,subtitle]=titles[state.view];$('#page-title').textContent=title;$('#page-subtitle').textContent=subtitle;
  const content=$('#content');content.replaceChildren();
  if(state.view==='overview')overview(content);
  else if(state.view==='evidence')evidenceView(content);
  else if(state.view==='imports')importsView(content);
  else if(state.view==='review')reviewView(content);
  else if(state.view==='field')fieldView(content);
  else if(state.view==='sources')sourcesView(content);
}
function card(item){
  const badge=pill(labels[item.freshness],item.freshness);
  const b=node('button',{class:'asset-card',onClick:()=>detail(item)},[
    node('div',{class:'asset-top'},[node('span',{class:'asset-name',text:item.name}),badge]),
    node('div',{class:'asset-property',text:property(item.variable_key)}),
    node('div',{class:'asset-value',text:valueOf(item.current)}),
    node('div',{class:'asset-bottom'},[node('span',{text:item.age_seconds===null?'Observation age unknown':`Observed ${duration(item.age_seconds)} before cutoff`}),node('span',{text:`${item.evidence_count} report${item.evidence_count===1?'':'s'} →`})])
  ]);
  if(item.scope_key)b.append(node('div',{class:'asset-property',text:item.scope_key}));
  if(item.comparison)b.append(node('div',{class:'asset-reason',text:`${labels[item.comparison.kind]}${item.comparison.pending?' · includes unreviewed evidence':''}`}));
  if(item.expired)b.append(node('div',{class:'asset-reason',text:'Source validity has expired. This does not establish an all-clear.'}));
  return b;
}
function overview(content){
  const cards=state.data.cards;
  const stats=[['Tracked properties',state.data.coverage.complete_inventory?state.data.coverage.tracked_properties:'—','Within the configured inventory'],['Needs another look',cards.filter(c=>['stale','unconfirmed','unknown_time'].includes(c.freshness)).length,'Old or unconfirmed observations'],['Differing reports',cards.filter(c=>c.comparison).length,'May include a change over time'],['Missing observations',cards.filter(c=>c.freshness==='missing').length,'Unknown is a meaningful state']];
  content.append(node('div',{class:'stats'},stats.map(([label,number,caption])=>node('div',{class:'stat'},[node('div',{class:'label',text:label}),node('div',{class:'number',text:String(number)}),node('div',{class:'caption',text:caption})]))));
  content.append(node('div',{class:'section-title'},[node('h2',{text:'The local picture'}),node('span',{text:'Reported conditions · inspect each source'})]));
  const grid=node('div',{class:'overview-grid'}),left=node('div'),filters=node('div',{class:'filter-row'});
  const types=[...new Set(cards.map(c=>c.entity_type))];
  for(const [key,label]of [['all','All observations'],...types.map(t=>[t,state.boot.entity_types.find(e=>e.entity_type===t)?.description??t])])filters.append(node('button',{class:`filter ${state.filter===key?'active':''}`,'aria-pressed':String(state.filter===key),text:label,onClick:()=>{state.filter=key;render();}}));
  const list=node('div',{class:'asset-list'}),search=node('input',{type:'search',placeholder:'Find a tracked place…','aria-label':'Find a tracked place',value:state.search});
  const draw=()=>{const filtered=cards.filter(c=>(state.filter==='all'||c.entity_type===state.filter)&&`${c.name} ${c.entity_key}`.toLowerCase().includes(state.search.toLowerCase()));list.replaceChildren(...(filtered.length?filtered.map(card):[empty('No tracked properties match this place.')]));};
  search.addEventListener('input',()=>{state.search=search.value;draw();});
  left.append(filters,node('div',{class:'place-search'},[search]),list);draw();
  const right=node('div',{class:'panel'});right.append(node('div',{class:'panel-header'},[node('h3',{text:'Asset locations'}),node('span',{text:'Geometry view'})]),geometry(),node('div',{class:'map-caption',text:state.data.incident.data_mode==='synthetic'?'Fictional asset geometry. No real-world basemap or routing.':'Source-provided asset geometry. No basemap or route validation.'}));
  right.append(node('div',{class:'panel-header'},[node('h3',{text:'What needs attention'}),node('span',{text:'Evidence gaps'})]));
  const briefing=node('div',{class:'briefing'});
  for(const c of cards.filter(c=>c.freshness!=='recent'||c.comparison).slice(0,4))briefing.append(node('div',{class:'briefing-item'},[node('p',{text:`${c.name}: ${labels[c.freshness].toLowerCase()}.`}),node('small',{text:c.rule?`Configured threshold: ${duration(c.rule.max_age_seconds)} · ${c.rule.threshold_basis.replaceAll('_',' ')}`:'No usable observation or configured age threshold.'})]));
  right.append(briefing);grid.append(left,right);content.append(grid);
}
function geometry(){
  const entities=state.data.entities.filter(e=>e.geometry && ['Point','LineString'].includes(e.geometry.type));
  if(!entities.length)return empty('No supported location geometry is available.');
  const root=svg('svg',{class:'geometry',viewBox:'0 0 440 260',role:'img','aria-label':'Source-provided asset geometry. Not a route map.'});
  const points=entities.flatMap(e=>e.geometry.type==='Point'?[e.geometry.coordinates]:e.geometry.coordinates);
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),minX=Math.min(...xs),minY=Math.min(...ys),dx=Math.max(...xs)-minX||.01,dy=Math.max(...ys)-minY||.01;
  const project=p=>[45+(p[0]-minX)/dx*290,215-(p[1]-minY)/dy*155];
  for(let x=0;x<440;x+=40)root.append(svg('line',{x1:x,x2:x,y1:0,y2:260,class:'gridline'}));
  for(let y=0;y<260;y+=40)root.append(svg('line',{x1:0,x2:440,y1:y,y2:y,class:'gridline'}));
  for(const e of entities){
    const coord=e.geometry.type==='Point'?e.geometry.coordinates:e.geometry.coordinates.at(-1),[x,y]=project(coord);
    if(e.geometry.type==='LineString')root.append(svg('path',{d:e.geometry.coordinates.map((p,i)=>`${i?'L':'M'}${project(p).join(',')}`).join(' ')}));
    root.append(svg('circle',{cx:x,cy:y,r:7,class:'asset-point'}));
    const text=svg('text',{x:x+10,y:y-10});text.textContent=e.name;root.append(text);
  }
  return root;
}
function table(headers,rows){return node('div',{class:'table-wrap'},[node('table',{},[node('thead',{},[node('tr',{},headers.map(h=>node('th',{scope:'col',text:h})))]),node('tbody',{},rows.map(row=>node('tr',{},row.map(cell=>node('td',{},cell instanceof Node?[cell]:[String(cell??'—')])))))])]);}
function evidenceView(content){
  content.append(node('div',{class:'section-title'},[node('h2',{text:'Observation → receipt'}),node('span',{text:'Line = delivery delay · dot = receipt'})]));
  const events=state.data.evidence.filter(e=>e.observed_end).slice(0,20);
  if(events.length){
    const values=events.flatMap(e=>[Date.parse(e.observed_end),Date.parse(state.asOf&&state.data.incident.data_mode==='synthetic'?e.scenario_received_at??e.ingested_at:e.ingested_at)]),min=Math.min(...values),max=Math.max(...values),span=max-min||1;
    const panel=node('div',{class:'panel timeline'});
    for(const e of events){const obs=Date.parse(e.observed_end),recv=Date.parse(state.asOf&&state.data.incident.data_mode==='synthetic'?e.scenario_received_at??e.ingested_at:e.ingested_at),track=node('div',{class:'timeline-track'}),bar=node('span',{class:'timeline-bar'}),dot=node('span',{class:'timeline-dot'});
      bar.style.left=`${(obs-min)/span*96}%`;bar.style.width=`${Math.max(0,(recv-obs)/span*96)}%`;dot.style.left=`${(recv-min)/span*96}%`;track.append(bar,dot);
      panel.append(node('div',{class:'timeline-row'},[node('span',{text:`${e.name} · ${valueOf(e)}`}),track]));}
    panel.append(node('div',{class:'timeline-labels'},[node('span',{text:fmt(min)}),node('span',{text:fmt(max)})]));content.append(panel);
  }
  content.append(node('div',{class:'section-title'},[node('h2',{text:'Evidence ledger'}),node('span',{text:`${state.data.evidence.length} visible claims`})]));
  content.append(table(['Place / property','Reported value','Observed','Received','Review',''],state.data.evidence.map(e=>[
    `${e.name} · ${property(e.variable_key)}`,valueOf(e),fmt(e.observed_end),fmt(e.ingested_at),pill(e.review_state.replaceAll('_',' '),e.review_state),
    node('button',{class:'quiet',text:'Inspect →',onClick:()=>detail(state.data.cards.find(c=>c.entity_key===e.entity_key&&c.variable_key===e.variable_key&&c.scope_key===e.scope_key))})])));
}
function detail(item){
  if(!item)return;$('#detail-title').textContent=`${item.name} · ${property(item.variable_key)}`;
  const content=$('#detail-content');content.replaceChildren();
  content.append(node('div',{class:'preview-summary'},[pill(labels[item.freshness],item.freshness),node('span',{text:`Observation age: ${duration(item.age_seconds)}`}),node('span',{text:`Verified independent origins: ${item.verified_origins??0}`})]));
  if(item.rule)content.append(node('p',{class:'form-hint',text:`Freshness threshold: ${duration(item.rule.max_age_seconds)}. Basis: ${item.rule.threshold_basis.replaceAll('_',' ')}. ${item.rule.notes??''}`}));
  if(item.comparison)content.append(node('div',{class:'confirmation',text:item.comparison.kind==='possible_state_change'?'Different values were observed at different times. Conditions may have changed; this is not automatically a contradiction.':'Comparable observation intervals overlap and reported values differ. Inspect both sources.'}));
  if(item.scope_key)content.append(node('p',{class:'form-hint',text:`Scope: ${item.scope_key}`}));
  for(const e of state.data.evidence.filter(e=>e.entity_key===item.entity_key&&e.variable_key===item.variable_key&&e.scope_key===item.scope_key)){
    const event=node('article',{class:'detail-event'},[
      node('div',{class:'event-heading'},[node('strong',{text:e.source}),pill(e.review_state.replaceAll('_',' '),e.review_state)]),
      node('div',{class:'event-value',text:valueOf(e)}),node('div',{class:'event-times'},[
        node('div',{},['Observed',node('strong',{text:fmt(e.observed_end)})]),node('div',{},['Received by this system',node('strong',{text:fmt(e.ingested_at)})])]),
      node('p',{class:'muted',text:`Publisher: ${e.publisher} · Claim ${e.claim_id}`})]);
    if(e.scenario_received_at)event.append(node('p',{class:'form-hint',text:`Fictional replay receipt: ${fmt(e.scenario_received_at)}`}));
    if(e.note)event.append(node('p',{text:e.note}));
    if(e.declared_origin_key)event.append(node('p',{class:'form-hint',text:`Declared upstream origin: ${e.declared_origin_key}. A declaration does not verify independence.`}));
    if(e.source_url && /^https:\/\//i.test(e.source_url))event.append(node('a',{href:e.source_url,target:'_blank',rel:'noopener noreferrer',text:'Open registered source ↗'}));
    content.append(event);
  }
  if(!item.evidence_count)content.append(empty('This property is tracked, but no eligible observation is available at this cutoff.'));
  $('#evidence-dialog').showModal();
}
function importsView(content){
  const layout=node('div',{class:'import-layout'}),panel=node('section',{class:'panel form-panel'}),form=node('form',{id:'import-form'});
  panel.append(node('h2',{text:'Preview before publishing'}),node('p',{text:'Up to 500 observations per CSV. Invalid rows are explained before you commit. All imported claims enter review.'}));
  const file=node('input',{type:'file',accept:'.csv,text/csv','aria-label':'Choose CSV file'}),area=node('textarea',{class:'import-text',rows:'8',required:'',placeholder:'Paste CSV data here…','aria-label':'CSV contents'});
  file.addEventListener('change',async()=>{const selected=file.files[0];if(selected){if(selected.size>256*1024)return error('CSV must be at most 256 KiB.');area.value=await selected.text();}});
  form.append(node('label',{},['Choose a CSV',file]),node('label',{},['Or paste its contents',area]));
  const mappings=node('details');mappings.append(node('summary',{text:'Column mapping'}));const mapGrid=node('div',{class:'mapping-grid'});
  const fields=['entity_key','variable_key','value','observed_at','record_key','scope_key','unit_key'];
  for(const key of fields)mapGrid.append(node('label',{},[key,node('input',{name:key,value:key,maxlength:'100'})]));mappings.append(mapGrid);form.append(mappings);
  const submit=node('button',{class:'primary',type:'submit',text:'Analyze import →'});form.append(node('div',{class:'dialog-actions'},[submit]));
  form.addEventListener('submit',async e=>{e.preventDefault();submit.disabled=true;try{state.importJob=await api(endpoint('imports/preview'),{csv:area.value,mapping:Object.fromEntries(fields.map(k=>[k,mapGrid.querySelector(`[name="${k}"]`).value]))});renderPreview();}catch(err){error(err.message);}finally{submit.disabled=false;}});
  panel.append(form);const help=node('section',{class:'panel form-panel'});
  help.append(node('p',{class:'eyebrow',text:'INCIDENT CATALOG'}),node('h3',{text:'Map your source to registered evidence.'}),node('p',{text:'Use an ISO observation time with Z or an explicit timezone. Leave it empty when unknown. Each record_key must identify one observation.'}),node('pre',{class:'sample',text:fields.join(',')}),node('p',{class:'form-hint',text:'Configured place/property pairs from the database:'}),...state.data.submission_fields.map(f=>node('p',{class:'form-hint',text:`${f.entity_key} · ${f.variable_key}`})));
  layout.append(panel,help);content.append(layout,node('div',{id:'import-preview'}));renderPreview();
}
function renderPreview(){
  const target=$('#import-preview'),job=state.importJob;if(!target || !job)return;
  target.replaceChildren(node('div',{class:'section-title'},[node('h2',{text:'Import preview'}),node('span',{text:'Original bytes preserved with SHA-256'})]),node('div',{class:'preview-summary'},[`${job.total} rows`,`${job.ready} ready`,`${job.quarantined} to quarantine`,`${job.unknown_times} unknown observation times`]),table(['Row','Result','Place / property','Value / issue'],job.outcomes.map(o=>[o.row,pill(o.status,o.status==='ready'?'recent':'stale'),o.entity_key?`${o.entity_key} · ${o.variable_key}`:'—',o.reason??String(o.value)])));
  const commit=node('button',{class:'primary',text:'Commit this import',disabled:job.committed?'':undefined,onClick:async()=>{commit.disabled=true;try{const result=await api(endpoint(`imports/${job.job_id}/commit`),{});job.committed=true;notice(`Import committed: ${result.imported} new, ${result.duplicates} duplicate, ${result.quarantined} quarantined. Claims await independent review.`);state.asOf=null;await load();}catch(e){error(e.message);commit.disabled=false;}}});
  target.append(node('div',{class:'dialog-actions'},[commit]));
}
function reviewView(content){
  const pending=state.data.evidence.filter(e=>e.review_state==='pending');
  content.append(node('div',{class:'section-title'},[node('h2',{text:'Unreviewed observations'}),node('span',{text:`${pending.length} in this evidence window`})]));
  if(!pending.length)return content.append(empty('No pending observations at this cutoff. Use current receipt time to see new submissions.'));
  for(const e of pending){const box=node('article',{class:'review-card'}),form=node('form',{class:'review-form'}),rationale=node('input',{required:'',maxlength:'2000',placeholder:'What evidence supports this decision?'}),decision=node('select',{'aria-label':'Review decision'},['accept','reject','needs_info'].map(v=>node('option',{value:v,text:v.replaceAll('_',' ')}))),button=node('button',{class:'primary',type:'submit',text:'Record review'});
    box.append(node('h3',{text:`${e.name} · ${property(e.variable_key)}: ${valueOf(e)}`}),node('p',{text:`${e.source} · observed ${fmt(e.observed_end)} · received ${fmt(e.ingested_at)}`}));if(e.note)box.append(node('p',{text:e.note}));
    form.append(node('label',{},['Rationale',rationale]),node('label',{},['Decision',decision]),button);
    form.addEventListener('submit',async ev=>{ev.preventDefault();button.disabled=true;try{await api(endpoint('reviews'),{claim_id:e.claim_id,decision:decision.value,rationale:rationale.value});notice('Review recorded. Earlier replay cutoffs retain their original review state.');await load();}catch(err){error(err.message);button.disabled=false;}});box.append(form);content.append(box);
  }
}
async function sourcesView(content){
  content.append(empty('Reading collection history…'));const incident=state.incident;
  try{const sources=await api(endpoint('sources'));if(state.view!=='sources'||state.incident!==incident)return;content.replaceChildren(node('div',{class:'section-title'},[node('h2',{text:'Registered workspace sources'}),node('span',{text:'Manual channels have no expected heartbeat'})]),table(['Source','Collection mode','Status','Last successful collection','Newest observation'],sources.map(s=>[s.title,s.update_mode,s.health?.replaceAll('_',' '),fmt(s.last_success_at),fmt(s.newest_observation_at)])));}catch(e){error(e.message);}
}
function draftKey(){return `feelfree-drafts:${state.boot.user?.name??'none'}:${state.incident}`;}
function drafts(){try{return JSON.parse(localStorage.getItem(draftKey())??'[]');}catch{return [];}}
function saveDraft(item){const rows=drafts();if(rows.length>=100)throw new Error('Device notebook is full (100 drafts). Sync or remove a draft.');if(!rows.some(r=>r.client_id===item.client_id))rows.push(item);localStorage.setItem(draftKey(),JSON.stringify(rows));}
function fieldView(content){
  const panel=node('section',{class:'panel form-panel'}),items=drafts();panel.append(node('p',{class:'eyebrow',text:'DEVICE NOTEBOOK'}),node('h2',{text:`${items.length} observation${items.length===1?'':'s'} awaiting sync`}),node('p',{text:'Drafts stay on this device until sent. The server records the actual receipt time. Offline capture works while this page remains open.'}));
  if(!items.length)panel.append(empty('No unsent field observations. Record an observation to begin.'));
  for(const item of items){const row=node('div',{class:'draft'},[node('p',{text:`${item.entity_key} · ${property(item.variable_key)}: ${item.value}`}),node('small',{text:`Observed ${fmt(item.observed_at)} · saved on device`})]);
    row.append(node('button',{class:'quiet',text:'Remove draft',onClick:()=>{localStorage.setItem(draftKey(),JSON.stringify(drafts().filter(r=>r.client_id!==item.client_id)));render();}}));panel.append(row);}
  const sync=node('button',{class:'primary',text:'Sync saved observations',disabled:items.length?undefined:'',onClick:async()=>{sync.disabled=true;let sent=0;for(const item of drafts()){try{await api(endpoint('observations'),item);localStorage.setItem(draftKey(),JSON.stringify(drafts().filter(r=>r.client_id!==item.client_id)));sent++;}catch(e){error(`Sync paused: ${e.message}. Unsent observations remain on this device.`);break;}}notice(`${sent} observation(s) received. Review is still required.`);state.asOf=null;await load();}});
  panel.append(node('div',{class:'dialog-actions'},[sync]));content.append(panel);
  const checks=node('section',{class:'panel form-panel'});checks.append(node('p',{class:'eyebrow',text:'ASSIGNED CHECKS'}),node('h2',{text:'What needs a fresh observation?'}));content.append(checks);
  const incident=state.incident;
  api(endpoint('checks')).then(tasks=>{
    if(state.view!=='field'||state.incident!==incident)return;
    if(!tasks.length){checks.append(empty('No checks are currently assigned to you in this incident.'));return;}
    for(const task of tasks)checks.append(node('div',{class:'draft'},[node('h3',{text:task.name}),node('p',{text:task.required_observation}),node('small',{text:`${task.status.replaceAll('_',' ')} · Due ${fmt(task.due_at)}`}),node('button',{class:'quiet',text:'Record an observation →',onClick:()=>{openReport();$('#report-entity').value=task.entity_key;populateProperties();$('#report-property').value=task.variable_key;populateValue();}})]));
    checks.append(node('p',{class:'form-hint',text:'Submitting an observation adds evidence. It does not automatically resolve the assigned check.'}));
  }).catch(e=>error(e.message));
}
let reportId=null,confirmed=false;
function openReport(){
  if(!state.data||$('#new-report').disabled)return;const form=$('#report-form');form.reset();reportId=crypto.randomUUID();confirmed=false;$('#report-confirmation').hidden=true;$('#submit-report').textContent='Review observation →';form.querySelector('.form-error').textContent='';
  const places=state.data.entities.filter(e=>state.data.submission_fields.some(f=>f.entity_key===e.entity_key));
  $('#report-entity').replaceChildren(...places.map(e=>node('option',{value:e.entity_key,text:e.name})));populateProperties();
  const local=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,19);form.elements.observed_at.value=local;form.elements.observed_at.disabled=false;$('#report-dialog').showModal();
}
function populateProperties(){
  const e=state.data.entities.find(e=>e.entity_key===$('#report-entity').value);
  const variables=state.boot.variables.filter(v=>state.data.submission_fields.some(f=>f.entity_key===e?.entity_key&&f.variable_key===v.variable_key));
  $('#report-property').replaceChildren(...variables.map(v=>node('option',{value:v.variable_key,text:v.display_name})));populateValue();
}
function populateValue(){
  const v=state.boot.variables.find(v=>v.variable_key===$('#report-property').value);if(!v)return;
  const input=v.value_kind==='categorical'?node('select',{name:'value',required:''},v.allowed_values.map(t=>node('option',{value:t,text:t.replaceAll('_',' ')}))):node('input',{name:'value',type:'number',step:v.value_kind==='count'?'1':'any',required:'',min:v.valid_min??undefined,max:v.valid_max??undefined});
  $('#value-control').replaceChildren(node('label',{},[`Reported value${v.unit_symbol?' ('+v.unit_symbol+')':''}`,input]));
  const existing=state.data.cards.find(c=>c.entity_key===$('#report-entity').value&&c.variable_key===v.variable_key);$('#report-form').elements.scope_key.value=existing?.scope_key??'';
}
function reportPayload(){const f=$('#report-form');return {client_id:reportId,entity_key:f.elements.entity_key.value,variable_key:f.elements.variable_key.value,value:f.elements.value.value,observed_at:f.elements.unknown_time.checked?null:new Date(f.elements.observed_at.value).toISOString(),scope_key:f.elements.scope_key.value,note:f.elements.note.value};}
$('#report-form').addEventListener('submit',async e=>{
  e.preventDefault();const f=e.currentTarget,button=$('#submit-report');f.querySelector('.form-error').textContent='';
  try{const payload=reportPayload();if(!confirmed){$('#report-confirmation').textContent=`${state.data.entities.find(e=>e.entity_key===payload.entity_key)?.name}: ${property(payload.variable_key)} = ${payload.value}. Observed ${fmt(payload.observed_at)}${payload.scope_key?'. Scope: '+payload.scope_key:''}. This observation will await review.`;$('#report-confirmation').hidden=false;button.textContent='Submit observation';confirmed=true;return;}
    button.disabled=true;const result=await api(endpoint('observations'),payload);$('#report-dialog').close();notice(result.duplicate?'This observation was already received. No duplicate was created.':'Observation received. It is awaiting review; your report has not replaced the confirmed condition.');state.asOf=null;await load();
  }catch(err){f.querySelector('.form-error').textContent=err.offline&&state.boot.user?.role==='responder'?'Connection unavailable. Save this observation on your device and sync later.':err.message;}finally{button.disabled=false;}
});
$('#report-form').addEventListener('input',()=>{confirmed=false;$('#report-confirmation').hidden=true;$('#submit-report').textContent='Review observation →';});
$('#save-draft').addEventListener('click',()=>{try{if(!$('#report-form').reportValidity())return;saveDraft(reportPayload());$('#report-dialog').close();notice('Observation saved on this device. Open Field notebook to sync.');}catch(e){$('#report-form .form-error').textContent=e.message;}});
$('#report-entity').addEventListener('change',populateProperties);$('#report-property').addEventListener('change',populateValue);
$('#report-form').elements.unknown_time.addEventListener('change',e=>{$('#report-form').elements.observed_at.disabled=e.target.checked;});
$('#new-report').addEventListener('click',openReport);
for(const button of document.querySelectorAll('[data-close]'))button.addEventListener('click',()=>document.getElementById(button.dataset.close).close());
for(const button of document.querySelectorAll('[data-view]'))button.addEventListener('click',()=>switchView(button.dataset.view));
$('#switch-workspace').addEventListener('click',()=>$('#login-dialog').showModal());
async function logout(){await api('/api/logout',{});state.view='overview';state.asOf=null;state.importJob=null;await bootstrap();}
$('#public-role').addEventListener('click',async()=>{try{await logout();$('#login-dialog').close();}catch(e){error(e.message);}});
$('#logout').addEventListener('click',()=>logout().catch(e=>error(e.message)));
$('#login-form').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget;try{await api('/api/session',{token:form.elements.token.value});form.reset();form.querySelector('.form-error').textContent='';$('#login-dialog').close();await bootstrap();state.view=state.boot.user.role==='responder'?'field':'overview';render();}catch(err){form.querySelector('.form-error').textContent=err.message;}});
$('#incident').addEventListener('change',async e=>{state.incident=e.target.value;state.asOf=null;state.importJob=null;await load();});
$('#refresh').addEventListener('click',load);$('#latest').addEventListener('click',()=>{state.asOf=null;load();});
$('#replay-form').addEventListener('submit',e=>{e.preventDefault();if(state.boot.user?.role!=='analyst'||!state.data.replay_range)return;state.asOf=new Date($('#replay').value).toISOString();load();});
function connectivity(){$('#connection').textContent=navigator.onLine?'Connected':'Offline · device drafts available';}window.addEventListener('online',connectivity);window.addEventListener('offline',connectivity);connectivity();
setInterval(()=>{if(!state.asOf && !document.querySelector('dialog[open]')&&['overview','evidence'].includes(state.view))load();},60000);
bootstrap().catch(e=>{error(e.message);$('#content').replaceChildren(empty('Start the application database and provision the local workspace. See docs/application.md.'));});
