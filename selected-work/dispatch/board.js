'use strict';
const R = Relay;
const byId = id => document.getElementById(id);
const origin = window.PLAN?.date && R.validDay(PLAN.date) ? PLAN.date :
  new Intl.DateTimeFormat('sv-SE').format(new Date());
const formatDate = d => new Date(d+'T12:00:00Z').toLocaleDateString('en-US', {
  weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'UTC'
});
const formatTime = t => (Number(t.slice(0,2)) % 12 || 12) + t.slice(2) + (t < '12:00' ? ' AM' : ' PM');
const colors = {mia:'#b8a3ff',sam:'#7bcaff',hold:'#ffbf83'};
let stops = R.seed(origin), day = origin, filter = 'all', editing = null, previous = null;
const node = (tag, cls, copy) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (copy != null) el.textContent = copy;
  return el;
};
function svg(tag, attrs, message) {
  const n = document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [name,value] of Object.entries(attrs)) n.setAttribute(name,value);
  if (message) n.textContent = message;
  return n;
}
function map(list) {
  const coords = [[241,64],[349,95],[261,152],[478,38],[522,138],[640,77]];
  const tracks = byId('tracks'), points = byId('points');
  points.replaceChildren();
  tracks.replaceChildren();
  for (const driver of ['mia','sam']) {
    const path = list.filter(s => s.driver === driver).map(s => coords[s.area]);
    if (path.length < 2) continue;
    const d = path.map(([x,y],i) => (i ? 'L' : 'M')+x+' '+y).join(' ');
    tracks.append(svg('path',{d,fill:'none',stroke:'#101e34','stroke-width':8,'stroke-linejoin':'round'}),
      svg('path',{d,fill:'none',stroke:colors[driver],'stroke-width':3,'stroke-linejoin':'round','stroke-dasharray': '7 4'}));
  }
  coords.forEach(([x,y],area) => {
    const group = list.filter(s => s.area === area);
    if (!group.length) return;
    const g = svg('g',{transform:'translate('+x+' '+y+')'});
    const ink = colors[group.find(s=>!s.done)?.driver || group[0].driver];
    g.append(svg('circle',{r:15,fill:ink,opacity:.20}),
      svg('circle',{r:8,fill:ink,stroke:'#10213c','stroke-width':3}),
      svg('text',{'text-anchor':'middle',y:area===2 || area===4 || area===5?28:-17},
        R.districts[area]+(group.length>1?' ×'+group.length:'')));
    if (group.every(s=>s.done)) g.append(svg('path',{d:'M-3 0L-1 2L3 -2',stroke:'#101d37',fill:'none','stroke-width':1.9}));
    points.append(g);
  });
}
function act(cls, label, title, fn) {
  const b = node('button', cls, label);
  b.type = 'button';
  b.setAttribute('aria-label',title);
  b.addEventListener('click',fn);
  return b;
}
function stopCard(s) {
  const card = node('article','card'+(s.done?' finished':''));
  card.dataset.id = s.id;
  const panel = act('panel','', 'Edit '+s.name+', '+formatTime(s.time)+', '+R.team[s.driver],()=>openEditor(s));
  const row = node('span','row');
  row.append(node('span','',formatTime(s.time)),node('span','editLabel','Edit ↗'));
  const desc = node('span','service');
  desc.append(node('span','',R.districts[s.area]),node('em','','/'),node('span','',s.kind));
  panel.append(row,node('span','cardtitle',s.name),desc);
  const actions = node('div','actions');
  if (s.driver === 'hold') {
    for (const driver of ['mia','sam']) {
      const who = R.team[driver].split(' ')[0];
      actions.append(act('assign','Assign to '+who,'Assign '+s.name+' to '+who,()=>{
        try { save({...s, driver},s.name+' assigned to '+who+'.'); }
        catch(e) { openEditor(s); byId('driver').value = driver; showError(e); }
      }));
    }
  } else if (s.done) {
    const done = act('reopen','', 'Reopen completed stop '+s.name,()=>save({...s,done:false},s.name+' reopened.'));
    done.append(node('span','check','✓  Complete'),node('span','alt','↶  Reopen'));
    actions.append(done);
  } else {
    actions.append(act('complete','Mark complete','Mark '+s.name+' complete',()=>save({...s,done:true},s.name+' completed.')),
      act('move','Reassign','Reassign '+s.name,()=>{openEditor(s);byId('driver').focus();}));
  }
  card.append(panel,actions);
  return card;
}
function render() {
  byId('labelDate').textContent = formatDate(day);
  byId('boardDate').value = day;
  byId('prev').disabled = !R.validDay(R.shift(day,-1));
  byId('next').disabled = !R.validDay(R.shift(day,1));
  const {total,hold,done,active} = R.summary(stops,day);
  byId('count').textContent = total;
  byId('todo').textContent = hold;
  byId('done').textContent = done;
  byId('export').disabled = total === 0;
  byId('progressText').textContent = total ? Math.round(done / total * 100)+'% complete · '+
    active+' assigned and open' : 'No stops on this day';
  const bars = [];
  for(let i=0;i<total;i++) bars.push(node('i',i<done?'done':i<done+active?'active':'hold'));
  byId('progress').replaceChildren(...bars);
  document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(filter===b.dataset.filter)));
  const list = R.visible(stops,day,filter);
  map(list);
  const lanes = byId('lanes');
  lanes.replaceChildren();
  lanes.className = filter==='hold' ? 'narrow' : '';
  for (const [driver,name] of Object.entries(R.team)) {
    if ((filter==='hold' && driver!=='hold') || (filter==='done' && driver==='hold')) continue;
    const group = list.filter(s=>s.driver===driver);
    const section = node('section','lane '+driver);
    const title = node('h2'), left = node('span','name');
    left.append(node('span','avatar',driver==='hold'?'↗':name.split(' ').map(k=>k[0]).join('')),name);
    title.append(left,node('span','tally',group.length));
    section.append(title,...group.map(stopCard));
    const msg = driver==='hold' ? (total ? 'All stops assigned' : 'No stops yet') :
      filter==='done'?'Nothing completed':filter==='open'?'No open stops':'No stops assigned';
    if (!group.length) section.append(node('p','empty',msg));
    lanes.append(section);
  }
}
function toast(message,canUndo = false) {
  byId('notice').textContent = message;
  byId('toast').hidden = false;
  byId('undo').hidden = !canUndo;
}
function hideToast() { byId('toast').hidden=true; }
function changeDay(d) {
  if (R.validDay(d)) {day=d;filter='all';hideToast();}
  render();
}
function snapshot() {return {stops,day,filter};}
function save(changed,detail) {
  const result = R.update(stops,changed);
  previous = snapshot();
  stops=result;day=changed.date;filter='all';
  if(byId('editor').open) byId('editor').close();
  render();
  toast(detail,true);
}
function showError(e) {
  byId('error').textContent=e.message;
  byId('error').hidden=false;
}
function openEditor(s) {
  editing=s?.id ?? null;
  byId('editTitle').textContent=s?'Edit stop':'Add stop';
  byId('save').textContent=s?'Save stop':'Add stop';
  byId('stopName').value=s?.name??'';
  byId('stopDate').value=s?.date??day;
  byId('time').value=s?.time??'13:00';
  byId('area').value=s?.area??0;
  byId('kind').value=s?.kind??'Drop off';
  byId('driver').value=s?.driver??'hold';
  byId('error').hidden=true;
  byId('editor').showModal();
}
byId('edit').onsubmit = e => {
  e.preventDefault();
  const prior=stops.find(s=>s.id===editing);
  const changed={id:editing,name:byId('stopName').value.trim(),area:+byId('area').value,
    kind:byId('kind').value,date:byId('stopDate').value,time:byId('time').value,
    driver:byId('driver').value,done:prior?.done??false};
  try {
    save(changed, changed.name+(changed.date!==day?' moved to '+formatDate(changed.date):prior?' updated':' added')+'.');
  } catch(err) { showError(err); }
};
R.districts.forEach((value,i)=>byId('area').add(new Option(value,i)));
Object.entries(R.team).forEach(([i,value])=>byId('driver').add(new Option(value,i)));
document.querySelectorAll('.close').forEach(b=>b.onclick=()=>byId('editor').close());
document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;hideToast();render();});
byId('add').onclick=()=>openEditor();
byId('prev').onclick=()=>changeDay(R.shift(day,-1));
byId('next').onclick=()=>changeDay(R.shift(day,1));
byId('today').onclick=()=>changeDay(origin);
byId('boardDate').onchange=e=>changeDay(e.target.value);
byId('reset').onclick=()=>{
  previous=snapshot();stops=R.seed(origin);changeDay(origin);toast('Sample day restored.',true);
};
byId('hide').onclick=hideToast;
byId('undo').onclick=()=>{
  if (!previous) return;
  ({stops,day,filter}=previous);previous=null;render();toast('Change undone.');
};
byId('export').onclick=()=>{
  const a=node('a');
  const blob=new Blob(['\uFEFF',R.csv(stops,day)],{type:'text/csv;charset=utf-8;'});
  a.href=URL.createObjectURL(blob);
  a.download='Relay-'+day+'.csv';
  document.body.append(a);
  a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
};
render();

// Only an offline preview harness injects PLAN. Opening index.html is always interactive.
function setup() {}
function draw(t) {
  if (!window.PLAN?.preview) return;
  window.scrollTo(0,0);
  if (byId('editor').open) byId('editor').close();
  hideToast();
  day=origin;filter='all';stops=R.seed(origin);render();
  if(t>=1) document.querySelector('.hold .assign').click();
  if(t>=2) document.querySelector('[data-id="1"] .move').click();
  if(t>=3) {
    byId('driver').value='sam';
    byId('time').value='11:05';
    byId('save').click();
  }
  if(t>=4) {
    byId('stopDate').value=R.shift(origin,1);
    byId('save').click();
  }
  if(t>=4.5 && t<5) {
    hideToast();
    window.scrollTo(0,document.querySelector('.hero').offsetTop-6);
  }
  if(t>=5) byId('next').click();
}
