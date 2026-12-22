const origin = 'https://rwaresearch.info/';
const day = /^\d{4}-\d{2}-\d{2}$/;
const slug = /^[a-z0-9_-]+$/i;

const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC'
});
const dollars = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 5 });

function dateLabel(value) {
  if (/^\d{4}$/.test(value)) return value;
  if (typeof value === 'string' && value.split('/').length === 2)
    return value.split('/').map(dateLabel).join('–');
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(value)) throw new Error('Invalid research date');
  const date = new Date(value);
  if (date.toISOString().slice(0, value.length) !== value) throw new Error('Invalid date');
  return (day.test(value) ? dayFormat : monthFormat).format(date);
}

function money(value) {
  if (!Number.isFinite(value) || value <= 0) throw new Error('Invalid dollar value');
  const [base, suffix] =
    value >= 1e12 ? [1e12, 'T'] : value >= 1e9 ? [1e9, 'B'] : value >= 1e6 ? [1e6, 'M'] : [1, ''];
  return '$' + dollars.format(value / base) + suffix;
}

function options(answer, alternatives) {
  const choices = [...new Set([answer, ...alternatives])].slice(0, 4);
  if (choices.length !== 4) throw new Error('Not enough distinct choices');
  return choices;
}

function amounts(value, peers = []) {
  const factors = [0.35, 0.65, 1.4, 2.5, 4.5, 0.15];
  const offset = Math.round(Math.log10(value) * 10) % factors.length;
  const plausible = peers
    .filter((n) => n > 0 && (n < value * 0.9 || n > value * 1.1))
    .sort((a, b) => Math.abs(Math.log(a / value)) - Math.abs(Math.log(b / value)))
    .slice(0, 3);
  const others = factors
    .slice(offset)
    .concat(factors.slice(0, offset))
    .map((x) => Number((x * value).toPrecision(3)));
  return options(money(value), plausible.concat(others).map(money));
}

function indexed(rows) {
  const result = new Map();
  for (const row of rows) {
    if (!row.id || !slug.test(row.id) || result.has(row.id)) throw new Error('Invalid or duplicate ID');
    result.set(row.id, row);
  }
  return result;
}

export function researchQuestions(data) {
  if (!/^2\./.test(data.schema_version) || data.meta.currency !== 'USD' || !day.test(data.meta.updated))
    throw new Error('Unsupported research edition');
  dateLabel(data.meta.updated);
  const sources = indexed(data.sources);
  const desks = indexed(data.desks);
  const figures = indexed(data.figures);
  const topics = indexed(data.questions);
  const current = [...figures.values()].filter((f) => f.status === 'current');
  const covered = new Set();
  const cards = [];
  const cite = (id) => {
    const source = sources.get(id);
    if (!source?.publisher) throw new Error('Missing publisher for ' + id);
    covered.add(id);
    return source.publisher + ' · ' + dateLabel(source.published);
  };
  for (const f of figures.values()) {
    if (f.status === 'superseded') {
      covered.add(f.source);
      continue;
    }
    const desk = desks.get(f.desk)?.name;
    if (!desk || f.status !== 'current' || !f.definition?.trim()) throw new Error('Invalid claim ' + f.id);
    const source = cite(f.source);
    dateLabel(f.published);
    const when = dateLabel(f.as_of || f.published);
    const amount = money(f.value_usd);
    const forecast = f.kind === 'forecast';
    const period = forecast && f.horizon ? ' for ' + f.horizon : '';
    const scenario =
      f.low_usd === f.value_usd && f.high_usd > f.value_usd
        ? 'low end'
        : f.scenario
          ? f.scenario + ' case'
          : forecast
            ? 'estimate'
            : 'reported value';
    const subject = f.definition
      .split(/\s[–·]\s|\. (?=[A-Z])/)[0]
      .replace(/[. ]+$/, '')
      .replace(/ today$/, '')
      .replace(/ by (the end of )?20\d\d$/, '');
    const prompt = desk + ' · ' + when + ' · ' + subject + '. What was the ' + scenario + period + '?';
    const question = {
      c: f.metric === 'securitization' ? 'issuer' : 'market',
      s: source,
      ref: '#claim-' + f.id,
      date: f.published,
      e: desk + ' reported ' + amount + period + '. ' + f.definition
    };
    if (/\$|\b(?:million|billion|trillion)\b/i.test(subject) || cards.some((item) => item.q === prompt)) {
      const peers = [...desks.values()].map((d) => d.name).filter((n) => n && n !== desk);
      if (new Set(peers).size < 3) continue;
      question.q = 'Who reported ' + amount + period + ' in ' + dateLabel(f.published) + '? ' + f.definition;
      question.a = options(desk, peers);
    } else {
      question.q = prompt;
      const peers = current
        .filter((other) => other.metric === f.metric && other.kind === f.kind && other.horizon === f.horizon)
        .map((other) => other.value_usd);
      question.a = amounts(f.value_usd, peers);
    }
    cards.push(question);
  }
  if (!cards.length) throw new Error('No published claims');

  const projections = current
    .filter(
      (f) =>
        f.kind === 'forecast' &&
        f.horizon === 2030 &&
        f.metric === 'market_size' &&
        f.scenario === 'base' &&
        !f.asset_class
    )
    .sort((a, b) => b.published.localeCompare(a.published));
  const items = [];
  for (const f of projections) {
    const label = desks.get(f.desk).name;
    const val = f.value_usd / 1e9;
    if (items.some((item) => item.label === label || item.val === val)) continue;
    items.push({ label, val });
    if (items.length === 4) break;
  }
  if (items.length === 4) {
    const ranking = items.slice().sort((a, b) => b.val - a.val);
    cards.push({
      c: 'market',
      type: 'order',
      items,
      ref: 'research#forecast',
      s: 'RWA Research · ' + dateLabel(data.meta.updated),
      q: 'Rank these 2030 market forecasts, largest first.',
      e:
        ranking.map((i) => i.label + ' ' + money(i.val * 1e9)).join(' > ') +
        '. The forecasts use different market definitions.'
    });
  }

  for (const row of data.funds || []) {
    if (!row.token || !row.rating || !row.network) throw new Error('Incomplete fund rating');
    const when = dateLabel(row.checked);
    cards.push({
      c: 'issuer',
      date: row.checked,
      ref: '#funds',
      s: cite(row.source),
      q:
        'What redemption rating did ' +
        row.token +
        ' have on ' +
        row.network +
        ' in the ' +
        when +
        ' comparison?',
      a: options(row.rating, [...data.funds.map((f) => f.rating).filter(Boolean), 'AAA', 'AA+', 'AA', 'A']),
      e:
        row.token +
        ' received ' +
        row.rating +
        ' for full and timely redemption on ' +
        row.network +
        '. ' +
        (row.redemption ||
          'The grade concerns redemption risk. It does not guarantee the value of a fund share.')
    });
  }

  for (const p of data.positions) {
    const topic = topics.get(p.question);
    if (topic?.type !== 'stance' || !p.value) continue;
    const stance = topic.values.find((v) => v.id === p.value);
    const desk = desks.get(p.desk)?.name;
    if (!stance || !desk) throw new Error('Unknown research position');
    const source = cite(p.source);
    const published = sources.get(p.source).published;
    const alternatives = topic.values.filter((v) => v !== stance).map((v) => v.label);
    if (alternatives.length < 2) continue;
    cards.push({
      c: 'market',
      date: published,
      s: source,
      q:
        topic.label +
        ' · Which view did RWA Research attribute to ' +
        desk +
        ' in ' +
        dateLabel(published) +
        '?',
      a: options(stance.label, [...alternatives, 'No stated position']),
      e: stance.description + (p.qualifier ? ' (' + p.qualifier + ')' : ''),
      ref: '?question=' + encodeURIComponent(topic.id) + '&desk=' + encodeURIComponent(p.desk) + '#explore'
    });
  }

  // A report can be published before it has any structured figures or positions.
  const publishers = [...new Set(data.sources.map((s) => s.publisher).filter(Boolean))];
  for (const source of data.sources) {
    if (covered.has(source.id) || !source.title || publishers.length < 4) continue;
    cards.push({
      c: 'issuer',
      date: source.published,
      s: cite(source.id),
      ref: 'research#sources',
      q: 'Who published “' + source.title + '”?',
      a: options(source.publisher, publishers),
      e: source.publisher + ' published this work in ' + dateLabel(source.published) + '.'
    });
  }
  return cards;
}

export function marketQuestions(data) {
  const rows = [];
  const latest = {};
  for (const key of [
    'distributed',
    'treasuries',
    'commodities',
    'stocks',
    'credit',
    'real-estate',
    'stablecoins',
    'llama',
    'buidl',
    'usyc',
    'usdc'
  ]) {
    const series = data.series[key];
    if (!series) continue;
    const date = Object.keys(series).sort().at(-1);
    if (!day.test(date) || !data.labels[key]) throw new Error('Invalid market reading');
    const value = series[date][0];
    const when = dateLabel(date);
    const provider = key === 'llama' ? 'DefiLlama' : 'RWA.xyz';
    const label = data.labels[key].split(' · ')[0];
    latest[key] = { date, value };
    rows.push({
      c: ['buidl', 'usyc', 'usdc'].includes(key) ? 'issuer' : 'market',
      date,
      q: label + ' · What value did ' + provider + ' report for ' + when + '?',
      a: amounts(value),
      s: provider + ' · ' + when,
      ref: '#weekly',
      e:
        'The ' +
        when +
        ' reading for ' +
        data.labels[key] +
        ' was ' +
        money(value) +
        '. ' +
        (key === 'distributed'
          ? 'This total excludes stablecoins and ledger-only records.'
          : 'Select this series in the history chart to compare dates.')
    });
  }
  if (!latest.distributed) throw new Error('Missing market total');
  const { date, value } = latest.distributed;
  if (latest.treasuries?.date === date) {
    const funds = latest.treasuries.value;
    if (funds > value) throw new Error('Treasuries exceed the market');
    const pct = Number(((funds / value) * 100).toFixed(1)) + '%';
    rows.push({
      c: 'market',
      date,
      s: 'RWA.xyz · ' + dateLabel(date),
      ref: '#calculator',
      q: 'What share of transferable assets was in U.S. Treasury funds on ' + dateLabel(date) + '?',
      a: options(pct, ['12%', '27%', '43%', '68%']),
      e:
        money(funds) +
        ' in Treasury funds divided by ' +
        money(value) +
        ' in transferable assets gives ' +
        pct +
        '.'
    });
  }
  function compare(keys, category, title) {
    if (!keys.every((k) => latest[k]?.date === date)) return;
    const items = keys.map((k) => ({ label: data.labels[k].split(' · ')[0], val: latest[k].value / 1e9 }));
    if (new Set(items.map((i) => i.val.toFixed(2))).size !== items.length) return;
    const ranking = items.slice().sort((a, b) => b.val - a.val);
    const format =
      items.length === 2 ? { type: 'hl', left: items[0], right: items[1] } : { type: 'order', items };
    rows.push({
      c: category,
      ...format,
      q: title + ' on ' + dateLabel(date) + '?',
      ref: '#weekly',
      s: 'RWA.xyz · ' + dateLabel(date),
      e: ranking.map((i) => i.label + ' ' + money(i.val * 1e9)).join(' > ') + '.'
    });
  }
  compare(['buidl', 'usyc'], 'issuer', 'Which fund had more assets');
  compare(['commodities', 'credit'], 'market', 'Which category was larger');
  compare(
    ['treasuries', 'credit', 'commodities', 'stocks'],
    'market',
    'How did these categories rank by value'
  );
  const billions = value / 1e9;
  if (billions >= 1) {
    rows.push({
      c: 'market',
      type: 'slider',
      q: 'Estimate the transferable RWA market on ' + dateLabel(date) + '.',
      answer: billions,
      min: 0,
      max: 10 ** Math.ceil(Math.log10(billions * 1.2)),
      step: 0.01,
      dec: 2,
      suffix: 'B',
      tol: 0.15,
      e: 'RWA.xyz counted ' + money(value) + ' excluding stablecoins and ledger-only assets.',
      s: 'RWA.xyz · ' + dateLabel(date),
      ref: '#weekly'
    });
  }
  return rows.map((q) => ({ ...q, reading: true }));
}

export async function loadEdition(read = fetch, store = globalThis.caches?.default) {
  async function load(file, generate) {
    const url = origin + file;
    const key = 'https://rwaquiz.com/cache/v1/' + file;
    try {
      const res = await read(url, {
        signal: AbortSignal.timeout(4500),
        redirect: 'manual',
        cache: 'no-store'
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const questions = generate(data);
      const date = file === 'data.json' ? data.meta.updated : questions[0].date;
      const result = { questions, date };
      if (store) {
        const saved = Response.json(result, { headers: { 'Cache-Control': 'public, max-age=604800' } });
        await store.put(key, saved).catch(() => {});
      }
      return result;
    } catch (error) {
      console.warn(file + ' unavailable: ' + error.message);
      const saved = await store?.match(key).catch(() => null);
      return saved ? { ...(await saved.json()), cached: true } : null;
    }
  }
  const [research, market] = await Promise.all([
    load('data.json', researchQuestions),
    load('observations.json', marketQuestions)
  ]);
  return { research, market };
}

export function renderPage(html, edition) {
  const json = JSON.stringify(edition).replaceAll('<', '\\u003c');
  return html.replace('/* published edition */null', () => json);
}

export default {
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
    const headers = { 'Cache-Control': 'no-store' };
    if (path === '/questions.json') return Response.json(await loadEdition(), { headers });
    if (path !== '/' && path !== '/index.html') return new Response('Not found', { status: 404 });
    const [{ default: html }, edition] = await Promise.all([import('./index.html'), loadEdition()]);
    return new Response(renderPage(html, edition), {
      headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' }
    });
  }
};
