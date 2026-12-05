const $ = id => document.getElementById(id);
const num = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', {notation: 'compact', maximumFractionDigits: 1});
const usd = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 0});
const day = (v, o = {day: 'numeric', month: 'short'}) => new Date(v + 'T00:00:00Z').toLocaleDateString('en-GB', {...o, timeZone: 'UTC'});
const longDay = v => day(v, {weekday: 'short', day: 'numeric', month: 'short'});
const pct = n => n == null ? '—' : n.toFixed(2) + '%';
const pp = n => n == null ? 'n/a' : (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n).toFixed(2) + ' pp';
const fmt = (n, f) => n == null ? '—' : f.format(n);
const shift = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const level = r => r == null ? 'none' : r < .25 ? 's0' : r < .5 ? 's1' : r < 1 ? 's2' : r < 2 ? 's3' : 's4';
const trend = c => c == null ? 'na' : c >= .05 ? 'up' : c <= -.05 ? 'down' : 'flat';

// Filters live in the URL so a link reproduces the view.
const state = Object.fromEntries(new URLSearchParams(location.search));
let view, serial = 0, intro = true, chartIndex = null;

async function refresh() {
  const id = ++serial;
  const range = new URLSearchParams();
  if (state.start) range.set('start', state.start);
  if (state.end) range.set('end', state.end);
  const urls = ['/api/usage?' + range];
  if (state.service) urls.push('/api/usage?' + new URLSearchParams([...range, ['service', state.service]]));
  document.body.classList.add('loading');
  try {
    const responses = await Promise.all(urls.map(u => fetch(u)));
    const bodies = await Promise.all(responses.map(r => r.json().catch(() => ({}))));
    const failed = bodies.find((b, i) => !responses[i].ok);
    if (failed) throw new Error(failed.error ?? 'Usage data could not be loaded.');
    if (id !== serial) return;
    const [all, focus = all] = bodies;
    view = {all, focus};
    chartIndex = null;
    render();
    $('status').hidden = true;
    $('results').hidden = false;
    history.replaceState(null, '', '?' + new URLSearchParams(Object.entries(state).filter(([, v]) => v)));
  } catch (e) {
    if (id !== serial) return;
    showStatus(e.message + ' Change the filters or reset them.');
  } finally {
    if (id === serial) document.body.classList.remove('loading');
  }
}

function showStatus(text) {
  $('status-text').textContent = text;
  $('status').hidden = false;
}

function render() {
  renderControls(view.all);
  renderBrief(view.all);
  renderVitals(view.focus);
  renderBoard(view.all);
  renderChart(view.focus);
  renderQuality(view.focus);
}

function renderControls(d) {
  const select = $('service');
  if (select.options.length === 1) for (const s of d.services) select.add(new Option(s, s));
  select.value = state.service ?? '';
  for (const input of [$('start'), $('end')]) { input.min = d.first; input.max = d.last; }
  $('start').value = d.start;
  $('end').value = d.end;
  const length = d.daily.length;
  for (const b of document.querySelectorAll('[data-days]')) {
    const want = b.dataset.days === 'all' ? null : Number(b.dataset.days);
    const on = d.end === d.last && (want ? length === want : d.start === d.first);
    b.setAttribute('aria-pressed', on);
  }
  $('q').value = state.q ?? '';
}

function renderBrief(d) {
  const comparable = d.breakdown.filter(r => r.change != null).sort((a, b) => b.change - a.change);
  const top = comparable[0];
  const h1 = $('headline'), act = $('act');
  let action = null;
  h1.className = '';
  $('period').textContent = `${day(d.start)} to ${day(d.end, {day: 'numeric', month: 'short', year: 'numeric'})}, ${d.daily.length} day${d.daily.length === 1 ? '' : 's'}`;
  if (d.daily.length < 14) {
    h1.textContent = 'Too short to compare weeks.';
    $('detail').textContent = 'Week-over-week changes need at least 14 days. The heatmap below still shows every day you picked.';
    action = ['Show the last 14 days', () => setRange(14)];
  } else if (!top) {
    h1.textContent = 'No service has two full weeks to compare.';
    $('detail').textContent = 'A comparison needs seven reported days in each of the last two weeks.';
  } else if (top.change >= .05) {
    const recentRequests = top.days.slice(-7).reduce((n, x) => n + (x.requests ?? 0), 0);
    const excess = Math.round(top.change / 100 * recentRequests);
    // Service ids are lowercase, so keep the name out of the sentence-initial position.
    const name = document.createElement('b');
    name.textContent = top.service;
    h1.replaceChildren('Error rate is rising on ', name, '.');
    h1.className = 'alarm';
    $('detail').textContent = `Its error rate went from ${pct(top.previous)} to ${pct(top.recent)} week over week (${pp(top.change)}). That is roughly ${num.format(excess)} more failed requests in the last 7 days than last week's rate would have produced.`;
    if (state.service !== top.service) action = [`Focus on ${top.service}`, () => setService(top.service)];
  } else {
    h1.textContent = 'Nothing got worse this week.';
    $('detail').textContent = 'Every service with two complete weeks held steady or improved.';
  }
  if (h1.className === 'alarm') {
    renderSpark(top.days.slice(-14), [{rate: top.previous, from: 0, to: 7}, {rate: top.recent, from: 7, to: 14}], true,
      `${top.service}, daily error rate over the last 14 days. Dashed lines mark each week's overall rate.`);
  } else {
    const days = d.daily.slice(-14);
    renderSpark(days, [], false, `All services, daily error rate over the last ${days.length} day${days.length === 1 ? '' : 's'}.`);
  }
  const [tone, label] = h1.className === 'alarm' ? ['warn', 'Needs attention'] : top && d.daily.length >= 14 ? ['good', 'Steady'] : ['neutral', 'Limited comparison'];
  Object.assign($('pill'), {className: 'pill ' + tone, textContent: label});
  act.hidden = !action;
  if (action) { act.textContent = action[0]; act.onclick = action[1]; }

  const notes = [];
  const worst = d.breakdown.find(r => r.rate != null);
  if (worst) notes.push(['Highest error rate overall: ', worst.service, ` at ${pct(worst.rate)}.`]);
  const best = comparable.at(-1);
  if (best && best.change <= -.05) notes.push(['Most improved: ', best.service, `, ${pp(best.change)} week over week.`]);
  const blind = d.breakdown.filter(r => r.change == null).map(r => r.service);
  if (blind.length && d.daily.length >= 14) notes.push(['Can\'t compare weeks for ', blind.join(' and '), ': a day of their data is missing or unusable.']);
  if (d.missing) notes.push(['', `${d.missing} service-day${d.missing === 1 ? '' : 's'} missing`, ' in this period. See the data notes at the bottom.']);
  $('notes').replaceChildren(...notes.map(([a, b, c]) => {
    const li = document.createElement('li');
    const strong = document.createElement('b');
    strong.textContent = b;
    li.append(a, strong, c);
    return li;
  }));
}

const svgNs = 'http://www.w3.org/2000/svg';
function svgAdd(parent, tag, attrs, text) {
  const n = document.createElementNS(svgNs, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  parent.append(n);
  return n;
}

// Small chart beside the headline: the evidence for the claim, readable without scrolling.
function renderSpark(series, refs, alarm, caption) {
  const W = 420, H = 180, L = 4, R = 44, T = 26, B = 22, n = series.length;
  const max = Math.max(.1, ...series.map(p => p.rate ?? 0), ...refs.map(r => r.rate)) * 1.15;
  const w = (W - L - R) / n, x = i => L + w * i + w / 2, y = r => T + (H - T - B) * (1 - r / max);
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', caption);
  svg.classList.toggle('alarm', alarm);
  if (n === 14) {
    svgAdd(svg, 'rect', {class: 'week', x: L + w * 7, y: 0, width: w * 7, height: H - B});
    svgAdd(svg, 'text', {x: L + w * 3.5, y: 14, 'text-anchor': 'middle'}, 'week before');
    svgAdd(svg, 'text', {x: L + w * 10.5, y: 14, 'text-anchor': 'middle'}, 'last 7 days');
  }
  svgAdd(svg, 'line', {class: 'grid', x1: L, x2: W - R, y1: H - B, y2: H - B});
  let line = '', area = '', pen = false, runStart = 0;
  series.forEach((p, i) => {
    if (p.rate == null) {
      if (pen) area += `L${x(i - 1)},${H - B}L${x(runStart)},${H - B}Z`;
      pen = false;
      return;
    }
    if (!pen) runStart = i;
    line += (pen ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p.rate).toFixed(1);
    area += (pen ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p.rate).toFixed(1);
    pen = true;
  });
  if (pen) area += `L${x(n - 1)},${H - B}L${x(runStart)},${H - B}Z`;
  svgAdd(svg, 'path', {class: 'area', d: area});
  svgAdd(svg, 'path', {class: 'line', d: line});
  for (const r of refs) {
    svgAdd(svg, 'line', {class: 'ref', x1: L + w * r.from, x2: L + w * r.to, y1: y(r.rate), y2: y(r.rate)});
    if (r.to === n) svgAdd(svg, 'text', {class: 'ref-label', x: W - R + 6, y: y(r.rate) + 4}, pct(r.rate));
  }
  if (refs[0] && refs[0].to < n) svgAdd(svg, 'text', {class: 'ref-label', x: L + w * refs[0].to - 4, y: y(refs[0].rate) + 16, 'text-anchor': 'end'}, pct(refs[0].rate));
  if (n) {
    svgAdd(svg, 'text', {x: L, y: H - 4}, day(series[0].date));
    svgAdd(svg, 'text', {x: W - R, y: H - 4, 'text-anchor': 'end'}, day(series.at(-1).date));
  }
  $('spark').replaceChildren(svg);
  $('spark-caption').textContent = caption;
}

function renderVitals(d) {
  const s = d.summary;
  $('scope').textContent = state.service ? `Showing ${state.service} only` : `Showing all ${d.services.length} services`;
  $('requests').textContent = fmt(s.requests, compact);
  $('requests-sub').textContent = s.requests == null ? 'No usable traffic' : `${num.format(s.requests)}, about ${compact.format(s.requests / d.daily.length)} a day`;
  $('rate').textContent = pct(s.rate);
  $('errors').textContent = s.errors == null ? 'No usable error counts' : `${num.format(s.errors)} failed requests`;
  $('cost').textContent = fmt(s.cost, usd);
}

function renderBoard(d) {
  const board = $('board');
  const q = (state.q ?? '').trim().toLowerCase();
  const rows = d.breakdown.filter(r => r.service.includes(q));
  board.style.setProperty('--cols', d.daily.length);
  board.classList.toggle('focused', !!state.service);
  board.classList.toggle('intro', intro);
  intro = false;

  const axis = document.createElement('div');
  axis.className = 'axis';
  axis.setAttribute('aria-hidden', 'true');
  const ticks = document.createElement('div');
  ticks.className = 'ticks';
  const n = d.daily.length;
  d.daily.forEach((x, i) => {
    const span = document.createElement('span');
    if ((n - 1 - i) % 7 === 0) span.textContent = day(x.date);
    ticks.append(span);
  });
  axis.append(document.createElement('span'), ticks, Object.assign(document.createElement('span'), {className: 'num', textContent: 'Rate'}), Object.assign(document.createElement('span'), {className: 'num', textContent: 'vs last wk'}));

  const lines = rows.map(r => {
    const pressed = state.service === r.service;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'row';
    b.dataset.service = r.service;
    b.setAttribute('aria-pressed', pressed);
    b.setAttribute('aria-label', `${r.service}, error rate ${pct(r.rate)}, change versus last week ${pp(r.change)}. ${pressed ? 'Show all services' : 'Focus on this service'}.`);
    const cells = document.createElement('span');
    cells.className = 'cells';
    r.days.forEach((x, i) => {
      const c = document.createElement('i');
      c.className = level(x.rate);
      c.dataset.i = i;
      c.style.setProperty('--i', i);
      cells.append(c);
    });
    b.append(
      Object.assign(document.createElement('span'), {className: 'name', textContent: r.service}),
      cells,
      Object.assign(document.createElement('span'), {className: 'num', textContent: pct(r.rate)}),
      Object.assign(document.createElement('span'), {className: 'num ' + trend(r.change), textContent: pp(r.change)}),
    );
    return b;
  });
  board.replaceChildren(axis, ...(lines.length ? lines : [Object.assign(document.createElement('p'), {className: 'empty', textContent: `No service matches "${q}".`})]));
}

function cellText(service, x) {
  return x.rate == null
    ? `${service}, ${longDay(x.date)}: no usable report.`
    : `${service}, ${longDay(x.date)}: ${pct(x.rate)} errors on ${num.format(x.requests)} requests.`;
}

function renderChart(d) {
  const days = d.daily;
  const scope = state.service ?? 'all services';
  $('chart-title').textContent = `Daily error rate, ${scope}`;
  $('clear').hidden = !state.service;
  $('clear').textContent = 'Show all services';

  const W = 1080, H = 300, L = 44, R = 8, T = 22, B = 26;
  const w = (W - L - R) / days.length;
  const maxRate = Math.max(.2, Math.ceil(Math.max(...days.map(x => x.rate ?? 0)) * 4) / 4);
  const maxReq = Math.max(1, ...days.map(x => x.requests ?? 0));
  const y = r => T + (H - T - B) * (1 - r / maxRate);
  const x = i => L + w * i + w / 2;
  const svg = document.createElementNS(svgNs, 'svg');
  const add = (tag, attrs, text, parent = svg) => svgAdd(parent, tag, attrs, text);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('tabindex', '0');
  svg.setAttribute('aria-label', `Daily error rate for ${scope}, ${day(d.start)} to ${day(d.end)}. Use left and right arrow keys to read each day.`);

  if (days.length >= 14) {
    add('rect', {class: 'week', x: L + w * (days.length - 7), y: T - 18, width: w * 7, height: H - T - B + 18});
    add('text', {x: L + w * (days.length - 3.5), y: T - 6, 'text-anchor': 'middle'}, 'last 7 days');
  }
  for (const f of [0, .5, 1]) {
    add('line', {class: 'grid', x1: L, x2: W - R, y1: y(maxRate * f), y2: y(maxRate * f)});
    add('text', {x: L - 8, y: y(maxRate * f) + 4, 'text-anchor': 'end'}, (maxRate * f).toFixed(2).replace(/0$/, '') + '%');
  }
  const vols = days.map((p, i) => {
    const h = (p.requests ?? 0) / maxReq * (H - T - B) * .55;
    return add('rect', {class: 'vol', x: L + w * i + w * .14, y: H - B - h, width: w * .72, height: h, rx: 1.5});
  });
  // Break the line on unknown days instead of drawing through them.
  let path = '', pen = false;
  days.forEach((p, i) => {
    if (p.rate == null) { pen = false; add('text', {class: 'gap', x: x(i), y: H - B - 4, 'text-anchor': 'middle'}, '×'); return; }
    path += (pen ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p.rate).toFixed(1);
    pen = true;
  });
  add('path', {class: 'line', d: path});
  const step = Math.max(1, Math.round(days.length / 6));
  days.forEach((p, i) => {
    if (i % step === 0 || i === days.length - 1) add('text', {x: x(i), y: H - 6, 'text-anchor': 'middle'}, day(p.date));
  });
  const guide = add('line', {class: 'guide', y1: T, y2: H - B, x1: 0, x2: 0});
  const dot = add('circle', {class: 'dot', r: 5});

  const select = i => {
    chartIndex = i;
    const p = days[i];
    guide.setAttribute('x1', x(i)); guide.setAttribute('x2', x(i));
    dot.style.display = p.rate == null ? 'none' : '';
    if (p.rate != null) { dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(p.rate)); }
    vols.forEach((v, j) => v.classList.toggle('on', j === i));
    const services = state.service ? 1 : d.services.length;
    $('chart-readout').textContent = p.rate == null
      ? `${longDay(p.date)}: no usable report.`
      : `${longDay(p.date)}: ${pct(p.rate)} of ${num.format(p.requests)} requests failed (${num.format(p.errors)})${p.observed < services ? `, only ${p.observed} of ${services} services reported` : ''}.`;
  };
  days.forEach((_, i) => add('rect', {x: L + w * i, y: 0, width: w, height: H, fill: 'transparent'}).addEventListener('pointerenter', () => select(i)));
  svg.addEventListener('keydown', e => {
    const move = {ArrowLeft: -1, ArrowRight: 1}[e.key];
    if (!move) return;
    e.preventDefault();
    select(Math.min(days.length - 1, Math.max(0, chartIndex + move)));
  });
  select(days.length - 1);
  $('plot').replaceChildren(svg);
}

function renderQuality(d) {
  const services = state.service ? 1 : d.services.length;
  const notes = d.issues.map(i => `${longDay(i.date)}: ${i.service}, ${i.message.toLowerCase()}.`);
  for (const x of d.daily) if (x.observed < services) notes.push(`${longDay(x.date)}: only ${x.observed} of ${services} services have a usable report.`);
  $('quality').textContent = notes.length
    ? `Data notes: ${d.missing} missing service-day${d.missing === 1 ? '' : 's'}, ${d.issues.length} source issue${d.issues.length === 1 ? '' : 's'}`
    : 'Data notes: every service-day in this view is present';
  $('issues').replaceChildren(...(notes.length ? notes : ['Nothing to flag for this selection.']).map(t => Object.assign(document.createElement('li'), {textContent: t})));
}

function setService(service) {
  if (service) state.service = service; else delete state.service;
  refresh();
  if (service) $('chart-title').scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center'});
}

function setRange(days) {
  const {first, last} = view.all;
  state.end = last;
  state.start = days === 'all' ? first : [shift(last, 1 - days), first].sort().at(-1);
  refresh();
}

$('service').onchange = e => setService(e.target.value);
$('clear').onclick = () => setService('');
$('reset').onclick = () => { for (const k of Object.keys(state)) delete state[k]; refresh(); };
for (const b of document.querySelectorAll('[data-days]')) b.onclick = () => setRange(b.dataset.days === 'all' ? 'all' : Number(b.dataset.days));
$('controls').onsubmit = e => e.preventDefault();
for (const id of ['start', 'end']) $(id).onchange = () => {
  const start = $('start').value, end = $('end').value;
  if (!start || !end) return;
  if (start > end) return showStatus('The start date must be on or before the end date.');
  Object.assign(state, {start, end});
  refresh();
};
$('board').addEventListener('click', e => {
  const row = e.target.closest('.row');
  if (row) setService(state.service === row.dataset.service ? '' : row.dataset.service);
});
$('board').addEventListener('pointerover', e => {
  const cell = e.target.closest('.cells i');
  if (!cell) return;
  const r = view.all.breakdown.find(r => r.service === cell.closest('.row').dataset.service);
  $('readout').textContent = cellText(r.service, r.days[cell.dataset.i]);
});
$('q').oninput = e => {
  if (e.target.value) state.q = e.target.value; else delete state.q;
  renderBoard(view.all);
  history.replaceState(null, '', '?' + new URLSearchParams(Object.entries(state).filter(([, v]) => v)));
};
document.addEventListener('keydown', e => {
  if (e.key === '/' && !e.target.closest('input, select')) { e.preventDefault(); $('q').focus(); }
  if (e.key === 'Escape' && document.activeElement === $('q')) { $('q').value = ''; $('q').oninput({target: $('q')}); }
  else if (e.key === 'Escape' && state.service) setService('');
});
refresh();
