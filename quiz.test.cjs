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
