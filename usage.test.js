import test from 'node:test';
import assert from 'node:assert/strict';
import {prepare, dashboard, totals} from './usage.js';
import {createServer} from './server.js';

const row = {service:'search', region:'eu', date:'2026-10-01', requests:100, errors:2, cost_usd:5, p95_ms:50};

test('normalizes names, drops duplicates and quarantines conflicting keys regardless of input order', () => {
  const inputs=[row, {...row}, {...row, date:'2026-10-02'}, {...row,date:'2026-10-02',service:'Search',requests:60}];
  for (const items of [inputs,inputs.toReversed()]) {
    const d=prepare(items);
    assert.deepEqual(d.rows,[row]);
    assert.deepEqual(d.services,['search']);
    assert.equal(d.issues.length,2);
    assert.equal(dashboard(d,'search',d.first,d.last).missing,1);
  }
});

test('retains traffic when cost or latency is unknown and weights rates by requests', () => {
  const d=prepare([row,{...row,date:'2026-10-02',requests:900,errors:8,cost_usd:-3,p95_ms:null}]);
  assert.deepEqual(totals(d.rows),{requests:1000,errors:10,rate:1,cost:5});
  assert.equal(totals(d.rows.slice(1)).cost,null);
  assert.equal(totals([{...row,requests:0,errors:0}]).rate,null);
});

test('HTTP API, filters, comparison coverage and page assets', async t => {
  const server=createServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const get=path=>fetch('http://127.0.0.1:'+server.address().port+path);
  for (const path of ['/','/style.css','/app.js']) assert.equal((await get(path)).status,200);
  const full=await (await get('/api/usage')).json();
  assert.equal(full.daily.length,30);
  assert.equal(full.breakdown.length,8);
  assert.equal(full.missing,2);
  assert.equal(full.summary.requests,44133921);
  assert.equal(full.breakdown.find(r=>r.service==='payments-api').change,null);
  const search=await (await get('/api/usage?service=search&start=2026-10-17')).json();
  assert.equal(search.breakdown.length,1);
  assert.equal(search.daily.length,14);
  assert.ok(search.breakdown[0].change>1.8);
  const gap=await (await get('/api/usage?service=web-gateway&start=2026-10-19&end=2026-10-19')).json();
  assert.equal(gap.summary.requests,null);
  assert.equal(gap.missing,1);
  assert.deepEqual(gap.breakdown[0].days,[{date:'2026-10-19',rate:null,requests:null}]);
  assert.equal(full.breakdown[0].days.length,30);
  for (const query of ['service=unknown','start=2026-10-32','end=2026-09-30','start=2026-10-22&end=2026-10-21']) {
    assert.equal((await get('/api/usage?'+query)).status,400);
  }
});

test('Netlify function serves the same API', async () => {
  const {default: handler} = await import('./netlify/functions/usage.mjs');
  const ok = await handler(new Request('https://example.test/api/usage?service=search'));
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).breakdown[0].service, 'search');
  assert.equal((await handler(new Request('https://example.test/api/usage?start=2026-10-32'))).status, 400);
});
