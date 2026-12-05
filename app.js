const el = id => document.getElementById(id);
const number = new Intl.NumberFormat('en-US');
const usd = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const date = value => new Date(value + 'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
const pct = n => n === null ? '—' : n.toFixed(2) + '%';
const format = (n,fmt) => n === null ? '—' : fmt.format(n);
const change = n => n === null ? '—' : (n > 0 ? '+' : '') + n.toFixed(2) + ' pp';
let last, serial = 0;

function draw(days) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 660 155');
  svg.setAttribute('role','img');
  svg.setAttribute('aria-label','Daily error rates from ' + date(days[0].date) + ' to ' + date(days.at(-1).date));
  function add(tag,attrs,label,parent=svg) {
    const node = document.createElementNS(svg.namespaceURI,tag);
    for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
    if (label !== undefined) node.textContent=label;
    parent.append(node);
    return node;
  }
  const max = Math.max(0.2,Math.ceil(Math.max(...days.map(d=>d.rate ?? 0))*5)/5);
  for (const frac of [0,0.5,1]) {
    const y=122-104*frac;
    add('line',{x1:48,x2:655,y1:y,y2:y,stroke:'#dce7e0'});
    add('text',{x:0,y:y+4},(max*frac).toFixed(1)+'%');
  }
  const step=604/days.length;
  days.forEach((d,i)=>{
    const h=(d.rate ?? 0)/max*104;
    const bar=add('rect',{x:50+step*i,y:122-h,width:step*.72,height:h,rx:2,fill:'#348669'});
    add('title',{},date(d.date)+' · '+pct(d.rate),bar);
    if (d.rate === null) add('text',{x:50+step*i,y:119},'–');
  });
  add('text',{x:48,y:149},date(days[0].date));
  add('text',{x:655,y:149,'text-anchor':'end'},date(days.at(-1).date));
  el('plot').replaceChildren(svg);
}

function render(d) {
  if (!last) for (const name of d.services) el('service').add(new Option(name,name));
  last=d.last;
  el('period').textContent=date(d.start)+' – '+date(d.end)+' '+d.end.slice(0,4)+' · '+d.breakdown.length+' service'+(d.breakdown.length===1?'':'s');
  el('requests').textContent=format(d.summary.requests,number);
  el('rate').textContent=pct(d.summary.rate);
  el('errors').textContent=format(d.summary.errors,number)+' recorded errors';
  el('cost').textContent=format(d.summary.cost,usd);
  draw(d.daily);
  const ranked=d.breakdown.filter(r=>r.change!==null).sort((a,b)=>b.change-a.change);
  const top=ranked[0];
  el('signal').textContent=top?.change>0 ? top.service+' is worsening' : top ? 'No increase detected' : 'Comparison unavailable';
  el('detail').textContent=top?.change>0 ? 'Error rate rose from '+pct(top.previous)+' to '+pct(top.recent)+' over the latest two weeks ('+change(top.change)+'). Largest rise among comparable services.' : top ? 'Comparable services had flat or lower error rates in the latest week.' : 'Select a period with two complete weeks of traffic to compare error rates.';
  el('rows').replaceChildren(...d.breakdown.map(r=>{
    const tr=document.createElement('tr');
    for (const v of [r.service,format(r.requests,number),pct(r.rate),change(r.change),format(r.cost,usd)]) tr.insertCell().textContent=v;
    tr.cells[3].className=r.change>0?'up':'down';
    return tr;
  }));
  el('quality').textContent='Data quality · '+d.missing+' missing service-days · '+d.issues.length+' source notes';
  const notes=d.issues.map(i=>date(i.date)+' · '+i.service+' · '+i.message);
  for (const day of d.daily.filter(day=>day.observed<d.breakdown.length)) notes.push(date(day.date)+' · reporting coverage '+day.observed+' of '+d.breakdown.length+' services');
  el('issues').replaceChildren(...(notes.length?notes:['All selected service-days are present.']).map(note=>{
    const li=document.createElement('li');li.textContent=note;return li;
  }));
}
async function refresh() {
  const id=++serial;
  const params=new URLSearchParams();
  if (el('service').value) params.set('service',el('service').value);
  if (last && el('range').value!=='30') {
    const start=new Date(last);
    start.setUTCDate(start.getUTCDate()-Number(el('range').value)+1);
    params.set('start',start.toISOString().slice(0,10));
  }
  el('status').textContent='Loading usage data…';
  try {
    const response=await fetch('/api/usage?'+params);
    if (!response.ok) throw new Error();
    const data=await response.json();
    if (id!==serial) return;
    render(data); el('results').hidden=false; el('status').textContent='';
  } catch {
    if (id!==serial) return;
    el('results').hidden=true; el('status').textContent='Usage data could not be loaded. Reload the page to retry.';
  }
}
el('service').onchange=el('range').onchange=refresh;
refresh();
