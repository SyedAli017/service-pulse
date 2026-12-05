const fields = ['requests', 'errors', 'p95_ms', 'cost_usd'];

export function prepare(input) {
  const groups = new Map();
  const issues = [];
  const services = new Set();
  const dates = [];
  for (const source of input) {
    const service = source.service.trim().toLowerCase();
    const {date, region} = source;
    services.add(service);
    dates.push(date);
    const key = JSON.stringify([service, date, region]);
    const variants = groups.get(key) ?? new Map();
    const signature = JSON.stringify(fields.map(field => source[field]));
    if (variants.has(signature)) issues.push({service, date, message: 'Exact duplicate skipped'});
    variants.set(signature, {...source, service});
    groups.set(key, variants);
  }

  const rows = [];
  for (const variants of groups.values()) {
    const [row] = variants.values();
    const {service, date} = row;
    if (variants.size > 1) {
      issues.push({service, date, message: 'Conflicting records excluded'});
      continue;
    }
    for (const field of fields) {
      if (!Number.isFinite(row[field]) || row[field] < 0) {
        issues.push({service, date, message: field + ' unavailable'});
        row[field] = null;
      }
    }
    rows.push(row);
  }
  dates.sort();
  return {rows, issues, services: [...services].sort(), first: dates[0], last: dates.at(-1)};
}

const dayMs = 86400000;
function shift(date, days) {
  return new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
}

export function totals(rows) {
  const valid = rows.filter(r => r.errors !== null && r.requests !== null);
  const volume = valid.reduce((n, r) => n + r.requests, 0);
  const errors = valid.reduce((n, r) => n + r.errors, 0);
  const costs = rows.filter(r => r.cost_usd !== null);
  const traffic = rows.filter(r => r.requests !== null);
  return {
    requests: traffic.length ? traffic.reduce((n,r) => n + r.requests, 0) : null,
    errors: valid.length ? errors : null,
    rate: volume ? 100 * errors / volume : null,
    cost: costs.length ? costs.reduce((n,r) => n + Math.round(r.cost_usd * 100), 0) / 100 : null
  };
}

export function dashboard(data, service, start, end) {
  const selected = service ? [service] : data.services;
  const matches = r => selected.includes(r.service) && r.date >= start && r.date <= end;
  const rows = data.rows.filter(matches);
  const daily = [];
  let missing = 0;
  for (let date = start; date <= end; date = shift(date, 1)) {
    const day = rows.filter(r => r.date === date);
    const observed = new Set(day.map(r => r.service)).size;
    missing += selected.length - observed;
    daily.push({date, observed, ...totals(day)});
  }
  const breakdown = selected.map(name => {
    const subset = rows.filter(r => r.service === name);
    const windowRate = (from, to) => {
      const week = subset.filter(r => r.date >= from && r.date <= to && r.errors !== null && r.requests !== null);
      return new Set(week.map(r => r.date)).size === 7 ? totals(week).rate : null;
    };
    const previous = windowRate(shift(end,-13), shift(end,-7));
    const recent = windowRate(shift(end,-6), end);
    const days = daily.map(({date}) => {
      const t = totals(subset.filter(r => r.date === date));
      return {date, rate: t.rate, requests: t.requests};
    });
    return {service:name, ...totals(subset), days, recent, previous,
      change: previous === null || recent === null ? null : recent - previous};
  }).sort((a,b) => (b.rate ?? -1) - (a.rate ?? -1));
  return {services:data.services, first:data.first, last:data.last, start, end, daily, breakdown,
    summary:totals(rows), missing, issues:data.issues.filter(matches)};
}

function validDate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
}

// Shared by the local server and the Netlify function, so both validate the same way.
export function query(data, params) {
  const service = params.get('service');
  const start = params.get('start') ?? data.first;
  const end = params.get('end') ?? data.last;
  if ((service && !data.services.includes(service)) || !validDate(start) || !validDate(end) ||
      start < data.first || end > data.last || start > end)
    return {status: 400, body: {error: 'Choose a known service and dates inside the dataset.'}};
  return {status: 200, body: dashboard(data, service, start, end)};
}
