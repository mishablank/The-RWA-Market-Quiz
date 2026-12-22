const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const html = readFileSync(join(__dirname, 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
new vm.Script(script);
const bank = vm.runInNewContext(script.slice(0, script.indexOf('/* ================= engine')) + '\nBANK');

test('the cover matches the bank and each topic supports a full round', () => {
  assert.ok(html.includes('>' + bank.length + ' questions<'));
  assert.equal(new Set(bank.map(q => q.q)).size, bank.length);
  for (const topic of ['market', 'issuer']) {
    const questions = bank.filter(q => q.c === topic);
    assert.equal(questions.length, bank.length / 2);
    assert.ok(questions.filter(q => q.type).length >= 6);
    assert.ok(questions.filter(q => !q.type).length >= 14);
  }
});

test('every prompt has a source, explanation and unambiguous answer', () => {
  for (const q of bank) {
    assert.ok(q.q && q.s && q.e, q.q);
    if (!q.type) {
      assert.equal(q.a.length, 4, q.q);
      assert.equal(new Set(q.a).size, 4, q.q);
    } else if (q.type === 'slider') {
      assert.ok(q.min <= q.answer && q.answer <= q.max && q.tol > 0, q.q);
    } else {
      const items = q.type === 'order' ? q.items : [q.left, q.right];
      assert.equal(new Set(items.map(i => i.label)).size, items.length, q.q);
      assert.equal(new Set(items.map(i => i.val)).size, items.length, q.q);
    }
  }
});

test('the July Binance revision agrees with the 2030 ordering question', () => {
  const base = bank.find(q => /Binance.*2030.*base case/.test(q.q));
  assert.equal(base.a[0], '$661B');
  const rank = bank.find(q => q.type === 'order' && q.q.includes('2030'));
  assert.equal(rank.items.find(i => i.label === 'Binance base').val, 661);
  assert.doesNotMatch(JSON.stringify(rank), /2028/);
});

test('the December edition covers market measurement and investor rights', () => {
  const december = bank.filter(q => q.s.includes('Dec 2026'));
  for (const concept of [/Birdeye/i, /Treasur/i, /round.trip/i, /Harmonia/i,
                         /BENJI/i, /tranche/i, /WisdomTree/i, /Equiniti/i, /St. Louis/i]) {
    assert.ok(december.some(q => concept.test([q.q, q.a?.[0], q.e, q.s].join(' '))), String(concept));
  }
  for (const q of december) {
    assert.match(q.ref, /^(research)?#[a-z0-9-]+$/, q.q);
  }
  assert.doesNotMatch(bank.map(q => q.q).join('\n'), /today|current penetration/i);
});

const edition = {
  schema_version:'2.3.0', meta:{updated:'2026-12-23', currency:'USD'},
  desks:[{id:'bank',name:'Example Bank'}],
  sources:[{id:'outlook',publisher:'Example Bank',title:'Outlook',published:'2026-12-23'}],
  figures:[
    {id:'old',source:'outlook',desk:'bank',status:'superseded',value_usd:100e9},
    {id:'revised',source:'outlook',desk:'bank',status:'current',kind:'forecast',
     metric:'market_size',published:'2026-12-23',horizon:2030,scenario:'base',
     definition:'Transferable assets excluding stablecoins',value_usd:123e9},
  ],
  funds:[{token:'EXAMPLE',source:'outlook',network:'Solana',rating:'AA+',checked:'2026-12-23'}],
  questions:[],positions:[],
};
const observations = {
  series:{distributed:{'2026-12-22':[41e9], '2026-12-23':[45e9]},treasuries:{'2026-12-22':[15e9]}},
  labels:{distributed:'Transferable assets',treasuries:'Treasuries'}
};

test('new publications, corrections and supersessions update answers and evidence together', async () => {
  const {researchQuestions} = await import('./worker.mjs');
  const data = structuredClone(edition);
  const first = researchQuestions(data);
  assert.equal(first.find(q=>q.ref==='#claim-revised').a[0], '$123B');
  assert.ok(!first.some(q=>q.ref==='#claim-old'));
  assert.equal(first.find(q=>q.ref==='#funds').a[0], 'AA+');
  data.figures[1].value_usd = 177e9;
  data.figures.push({...data.figures[1],id:'new',horizon:2035,value_usd:501e9});
  data.funds[0].rating = 'AAA';
  const second = researchQuestions(data);
  const revised = second.find(q=>q.ref==='#claim-revised');
  assert.equal(revised.a[0], '$177B');
  assert.match(revised.e, /\$177B/);
  assert.equal(second.find(q=>q.ref==='#claim-new').a[0], '$501B');
  assert.equal(second.find(q=>q.ref==='#funds').a[0], 'AAA');
  assert.deepEqual(researchQuestions(data),second);
  for(const q of second) assert.equal(new Set(q.a).size,4);
});

test('market questions use dated readings and never combine mismatched dates', async () => {
  const {marketQuestions} = await import('./worker.mjs');
  const data = structuredClone(observations);
  const rows = marketQuestions(data);
  assert.ok(rows.some(q=>q.a[0]==='$45B' && q.q.includes('23 Dec 2026')));
  assert.ok(!rows.some(q=>q.q.includes('share')));
  data.series.treasuries['2026-12-23']=[9e9];
  assert.equal(marketQuestions(data).find(q=>q.q.includes('share')).a[0],'20%');
  data.series.distributed['2026-12-23']=[-1];
  assert.throws(()=>marketQuestions(data));
});

test('a bad feed never replaces the last verified questions or prevents recovery', async () => {
  const {loadEdition} = await import('./worker.mjs');
  const cache = new Map();
  const store = {match: async k=>cache.get(k)?.clone(),put: async (k,v)=>cache.set(k,v)};
  const input = structuredClone(edition);
  const read = async url=>Response.json(String(url).endsWith('/data.json') ? input : observations);
  const first = await loadEdition(read,store);
  assert.equal(first.research.date,'2026-12-23');
  input.schema_version = '99.0.0';
  const stale = await loadEdition(read,store);
  assert.ok(stale.research.cached);
  assert.deepEqual(stale.research.questions,first.research.questions);
  assert.ok(!stale.market.cached);
  input.schema_version='2.3.0';
  input.figures[1].value_usd=212e9;
  const fresh = await loadEdition(read,store);
  assert.equal(fresh.research.questions.find(q=>q.ref==='#claim-revised').a[0],'$212B');
  assert.ok(!fresh.research.cached);
  const failed = await loadEdition(async()=>{throw new Error('offline')});
  assert.equal(failed.research,null);
  assert.equal(failed.market,null);
});

test('source dates support the published research format including intervals', async () => {
  const {researchQuestions} = await import('./worker.mjs');
  const input = structuredClone(edition);
  input.sources[0].published = '2026-04/2026-06';
  assert.match(researchQuestions(input)[0].s,/Apr 2026–Jun 2026/);
  input.sources[0].published = '2026';
  assert.match(researchQuestions(input)[0].s,/2026$/);
  input.sources[0].published = '2026-02-31';
  assert.throws(()=>researchQuestions(input));
});

test('the live bank replaces static numbers, preserves historical questions and reverts cleanly', async () => {
  const {researchQuestions,marketQuestions} = await import('./worker.mjs');
  const context = vm.createContext({});
  vm.runInContext(script.slice(0,script.indexOf('/* ================= engine')),context);
  const published = {research:{questions:researchQuestions(edition)},market:{questions:marketQuestions(observations)}};
  const live = context.buildBank(published);
  assert.ok(live.some(q=>q.ref==='#claim-revised'));
  assert.ok(live.some(q=>q.a?.[0]==='$45B'));
  assert.ok(!live.some(q=>q.ref==='#claim-binance-2030-base' || q.ref==='research#forecast'));
  assert.ok(live.some(q=>q.q.includes('BENJI')));
  assert.equal(context.buildBank({research:null,market:null}).length,bank.length);
});

test('same-day comparisons disappear on ties or mixed dates', async () => {
  const {marketQuestions} = await import('./worker.mjs');
  const data = structuredClone(observations);
  data.labels.buidl='BUIDL';
  data.labels.usyc='USYC';
  data.series.buidl={'2026-12-23':[2e9]};
  data.series.usyc={'2026-12-22':[3e9]};
  const pair = ()=>marketQuestions(data).find(q=>q.type==='hl');
  assert.equal(pair(),undefined);
  data.series.usyc['2026-12-23']=[3e9];
  assert.equal(pair().right.val,3);
  data.series.usyc['2026-12-23']=[2e9];
  assert.equal(pair(),undefined);
});

test('published text cannot break out of the inline script', async () => {
  const {renderPage} = await import('./worker.mjs');
  const payload = '</script><script>alert(1)</script>$&';
  const data = {research:{date:'2026-12-23',questions:[{q:payload}]},market:null};
  const page = renderPage(html,data);
  assert.equal(page.match(/<script>/g).length,1);
  const source = page.match(/<script>([\s\S]*?)<\/script>/)[1];
  const rendered = vm.runInNewContext(source.slice(0,source.indexOf('/* ================= engine')) + '\nBANK');
  assert.equal(rendered.at(-1).q,payload);
});

test('new source-only reports and institutional positions generate sourced answers', async () => {
  const {researchQuestions} = await import('./worker.mjs');
  const data = structuredClone(edition);
  data.sources.push(...['A','B','C'].map(id=>({id,publisher:id,title:'Report '+id,published:'2026-12-24'})));
  data.questions.push({id:'rails',label:'Settlement',type:'stance',values:[
    {id:'public',label:'Public',description:'Public networks'},
    {id:'private',label:'Private',description:'Private networks'},
    {id:'both',label:'Both',description:'Both types of network'},
  ]});
  data.positions.push({question:'rails',desk:'bank',value:'both',source:'outlook'});
  const rows = researchQuestions(data);
  assert.equal(rows.find(q=>q.q.includes('Report C')).a[0],'C');
  const position = rows.find(q=>q.ref.includes('desk=bank'));
  assert.equal(position.a[0],'Both');
  assert.match(position.ref,/question=rails/);
  assert.equal(position.e,'Both types of network');
});

test('a publication changes the next draw without changing a round already in play', async () => {
  const {researchQuestions,marketQuestions} = await import('./worker.mjs');
  const vmScope = vm.createContext({});
  const setup = script.slice(0,script.indexOf('/* ================= engine'));
  const draw = script.slice(script.indexOf('function drawCat'),script.indexOf('function prepare'));
  vm.runInContext(setup+'\nconst shuffle=a=>a;\n'+draw,vmScope);
  const published = {research:{questions:researchQuestions(edition)},market:{questions:marketQuestions(observations)}};
  vmScope.data = published;
  const round = ()=>vm.runInContext('BANK=buildBank(data);drawCat("market",10)',vmScope);
  const first = round();
  const update = structuredClone(edition);
  update.figures[1].status='superseded';
  update.figures.push({...update.figures[1],id:'replacement',status:'current',published:'2026-12-24',value_usd:456e9});
  published.research.questions=researchQuestions(update);
  const next = round();
  assert.equal(first.find(q=>q.ref==='#claim-revised').a[0],'$123B');
  assert.equal(next.find(q=>q.ref==='#claim-replacement').a[0],'$456B');
  assert.ok(!next.some(q=>q.ref==='#claim-revised'));
  assert.ok(next.some(q=>q.reading));
  assert.equal(new Set(next.map(q=>q.q)).size,10);
});
