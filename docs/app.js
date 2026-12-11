/* ДІДЖИТЕЛ · Тендерна аналітика — логіка дашборду */
(() => {
'use strict';
const D = window.DATA;
const M = D.market;
const C = {}; M.cols.forEach((c, i) => (C[c] = i));
const DICT = M.dict;
const FONT = 'Manrope, system-ui, -apple-system, Segoe UI, sans-serif';

/* ---------------- palette (validated on #151a23) */
const S = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const GRAY = '#5c6576';
const INK = '#eef1f6', INK2 = '#9aa3b2', INK3 = '#6b7484', GRID = '#222938', AXIS = '#323a4a', SURF = '#151a23';
const STATUS = { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d' };
const CAT_ORDER = ['Комплекти за Каталогом АОЗ', 'Пайки ДПНП/ПНСП', 'Продуктові набори', 'Консерви / тушонка',
  'Каші та готові страви', 'Мед і джеми', 'Дріжджі', 'Інші продукти'];
const CAT_COLOR = {}; CAT_ORDER.forEach((c, i) => (CAT_COLOR[c] = i < 7 ? S[i] : GRAY));
const DIG = '#e76624';

/* ---------------- format */
const nf1 = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 });
const money = (v, unit = ' грн') => {
  if (v == null || isNaN(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return nf2.format(v / 1e9) + ' млрд' + unit;
  if (a >= 1e6) return nf1.format(v / 1e6) + ' млн' + unit;
  if (a >= 1e3) return nf1.format(v / 1e3) + ' тис' + unit;
  return nf0.format(v) + unit;
};
const moneyShort = v => money(v, '');
const int = v => (v == null || isNaN(v) ? '—' : nf0.format(v));
const pct = (v, d = 1) => (v == null || isNaN(v) ? '—' : (v * 100).toFixed(d).replace('.', ',') + '%');
const MONTHS = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
const mLabel = m => (m ? MONTHS[+m.slice(5, 7) - 1] + ' ’' + m.slice(2, 4) : '—');
const dLabel = d => (d ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : '—');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const short = (s, n = 38) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '—');
const prozorro = id => `https://prozorro.gov.ua/tender/${id}`;
const sum = (a, f) => a.reduce((s, x) => s + (f(x) || 0), 0);
const groupBy = (a, f) => { const m = new Map(); for (const x of a) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
const median = a => { const s = a.filter(v => v != null).sort((x, y) => x - y); if (!s.length) return null; const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
function monthRange(a, b) { const out = []; let [y, m] = a.split('-').map(Number); const [y2, m2] = b.split('-').map(Number); while (y < y2 || (y === y2 && m <= m2)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } } return out; }

/* ---------------- decode market */
const ORGS = M.orgs.map(([name, e], i) => ({ i, name, e }));
const DIG_ORG = ORGS.findIndex(o => o.e === D.digitel);
const T = M.rows.map((r, i) => ({
  i, id: r[C.id], d: r[C.d], m: r[C.d] ? r[C.d].slice(0, 7) : null,
  cust: DICT.customer[r[C.c]] || '—', ce: r[C.ce], region: DICT.region[r[C.r]] || 'Не вказано',
  type: DICT.type[r[C.t]] || '—', status: DICT.status[r[C.s]] || '—', cpv: DICT.cpv[r[C.cpv]] || '—',
  cat: DICT.cat[r[C.k]] || 'Інші продукти', item: r[C.i], q: r[C.q], unit: DICT.unit[r[C.u]] || '',
  b: r[C.b], n: r[C.n], w: r[C.w], ws: r[C.ws], cs: r[C.cs], cend: r[C.cend], vat: r[C.vat], bids: [],
}));
for (const [ti, oi, bid, code, init, drop] of M.bids) T[ti].bids.push({ o: oi, bid, code, init, drop, win: code === 1 || code === 2 });
const ALL_MONTHS = [...new Set(T.map(t => t.m).filter(Boolean))].sort();
const DIRECT = 'Закупівля без використання електронної системи';

/* ---------------- filters */
const F = { from: ALL_MONTHS[0], to: ALL_MONTHS[ALL_MONTHS.length - 1], region: '', type: '', compet: false, cats: new Set(CAT_ORDER) };
const $ = id => document.getElementById(id);
function initFilters() {
  const opt = m => `<option value="${m}">${mLabel(m)}</option>`;
  $('fFrom').innerHTML = ALL_MONTHS.map(opt).join(''); $('fTo').innerHTML = ALL_MONTHS.map(opt).join('');
  $('fFrom').value = F.from; $('fTo').value = F.to;
  const regs = [...new Set(T.map(t => t.region))].sort((a, b) => a.localeCompare(b, 'uk'));
  $('fRegion').innerHTML += regs.map(r => `<option>${esc(r)}</option>`).join('');
  const types = [...new Set(T.map(t => t.type))].sort();
  $('fType').innerHTML += types.map(r => `<option>${esc(r)}</option>`).join('');
  $('fCats').innerHTML = CAT_ORDER.map(c => `<button class="chip on" data-cat="${esc(c)}"><i style="background:${CAT_COLOR[c]}"></i>${esc(c)}</button>`).join('');
  $('fFrom').onchange = e => { F.from = e.target.value; if (F.from > F.to) { F.to = F.from; $('fTo').value = F.to; } refresh(); };
  $('fTo').onchange = e => { F.to = e.target.value; if (F.to < F.from) { F.from = F.to; $('fFrom').value = F.from; } refresh(); };
  $('fRegion').onchange = e => { F.region = e.target.value; refresh(); };
  $('fType').onchange = e => { F.type = e.target.value; refresh(); };
  $('fCompet').onchange = e => { F.compet = e.target.checked; refresh(); };
  $('fCats').onclick = e => {
    const b = e.target.closest('.chip'); if (!b) return;
    const c = b.dataset.cat;
    if (e.altKey || e.metaKey) { F.cats = new Set([c]); }
    else if (F.cats.has(c)) { if (F.cats.size > 1) F.cats.delete(c); } else F.cats.add(c);
    [...$('fCats').children].forEach(x => x.classList.toggle('on', F.cats.has(x.dataset.cat)));
    refresh();
  };
  $('fReset').onclick = () => {
    F.from = ALL_MONTHS[0]; F.to = ALL_MONTHS[ALL_MONTHS.length - 1]; F.region = ''; F.type = ''; F.compet = false; F.cats = new Set(CAT_ORDER);
    $('fFrom').value = F.from; $('fTo').value = F.to; $('fRegion').value = ''; $('fType').value = ''; $('fCompet').checked = false;
    [...$('fCats').children].forEach(x => x.classList.add('on')); refresh();
  };
}
function filtered() {
  return T.filter(t => t.m && t.m >= F.from && t.m <= F.to && F.cats.has(t.cat)
    && (!F.region || t.region === F.region) && (!F.type || t.type === F.type) && (!F.compet || t.type !== DIRECT));
}

/* ---------------- charts base */
const charts = {};
const TT = { backgroundColor: '#1b212c', borderColor: '#323a4a', borderWidth: 1, padding: [8, 12], textStyle: { color: INK, fontSize: 12, fontFamily: FONT }, extraCssText: 'border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.45)', confine: true };
const axisCat = (o = {}) => ({ type: 'category', axisLine: { lineStyle: { color: AXIS } }, axisTick: { show: false }, axisLabel: { color: INK2, fontSize: 11.5, fontFamily: FONT }, ...o });
const axisVal = (o = {}) => ({ type: 'value', axisLine: { show: false }, axisTick: { show: false }, splitLine: { lineStyle: { color: GRID } }, axisLabel: { color: INK3, fontSize: 11, fontFamily: FONT, formatter: v => moneyShort(v) }, ...o });
const legend = (o = {}) => ({ top: 0, left: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, itemGap: 14, textStyle: { color: INK2, fontSize: 12, fontFamily: FONT }, ...o });
function chart(id, opt) {
  const el = $(id); if (!el) return null;
  let c = charts[id];
  if (!c || c.isDisposed()) { c = echarts.init(el, null, { renderer: 'canvas' }); charts[id] = c; }
  c.setOption({ backgroundColor: 'transparent', textStyle: { fontFamily: FONT }, animationDuration: 450, animationDurationUpdate: 350, tooltip: TT, ...opt }, true);
  return c;
}
window.addEventListener('resize', () => Object.values(charts).forEach(c => c.resize()));
const hbar = (color, extra = {}) => ({ type: 'bar', barMaxWidth: 18, barCategoryGap: '28%', itemStyle: { color, borderRadius: [0, 4, 4, 0] }, ...extra });
const vbar = (color, extra = {}) => ({ type: 'bar', barMaxWidth: 26, itemStyle: { color, borderRadius: [4, 4, 0, 0] }, ...extra });
const tipRow = (color, name, val) => `<div style="display:flex;gap:14px;justify-content:space-between;align-items:center"><span><span class="dot" style="background:${color}"></span>${esc(name)}</span><b>${val}</b></div>`;

/* horizontal ranked bar chart */
function rankChart(id, items, { color = S[0], fmt = money, highlight, labelW = 210, onClick, rightPad } = {}) {
  if (rightPad == null) rightPad = Math.min(170, 18 + 6.2 * Math.max(4, ...items.map(r => fmt(r.v).replace(' грн', '').length)));
  const rows = items.slice().reverse();
  const c = chart(id, {
    grid: { left: 8, right: rightPad, top: 6, bottom: 6, containLabel: true },
    xAxis: axisVal({ splitLine: { show: false }, axisLabel: { show: false } }),
    yAxis: axisCat({ data: rows.map(r => r.name), axisLabel: { color: INK2, fontSize: 11.5, width: labelW, overflow: 'truncate', fontFamily: FONT }, axisLine: { show: false } }),
    tooltip: { ...TT, trigger: 'item', formatter: p => { const r = rows[p.dataIndex]; return `<b>${esc(r.name)}</b>${r.tip ? '<br>' + r.tip : ''}<br>${fmt(r.v)}`; } },
    series: [hbar(color, {
      data: rows.map(r => ({ value: r.v, itemStyle: { color: highlight && highlight(r) ? DIG : (r.color || color), borderRadius: [0, 4, 4, 0] } })),
      label: { show: true, position: 'right', color: INK2, fontSize: 11, fontFamily: FONT, formatter: p => fmt(rows[p.dataIndex].v).replace(' грн', '') },
    })],
  });
  if (onClick && c) { c.off('click'); c.on('click', p => onClick(rows[p.dataIndex])); }
  return c;
}

/* ---------------- table */
function table(el, cfg) {
  el = typeof el === 'string' ? $(el) : el;
  const st = el._st || (el._st = { page: 0, q: '', sort: cfg.sort || null, dir: cfg.dir || -1 });
  st.cfg = cfg;
  const draw = () => {
    const { cols, rows, pageSize = 25, onRow, rowClass, title } = st.cfg;
    let data = rows;
    if (st.q) { const q = st.q.toLowerCase(); data = data.filter(r => cols.some(c => String(c.v ? c.v(r) : r[c.k] ?? '').toLowerCase().includes(q))); }
    if (st.sort) {
      const c = cols.find(c => c.k === st.sort);
      const get = c && c.v ? c.v : r => r[st.sort];
      data = data.slice().sort((a, b) => { const x = get(a), y = get(b); if (x == null) return 1; if (y == null) return -1; return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'uk')) * st.dir; });
    }
    const pages = Math.max(1, Math.ceil(data.length / pageSize));
    st.page = Math.min(st.page, pages - 1);
    const view = data.slice(st.page * pageSize, (st.page + 1) * pageSize);
    const max = {};
    cols.filter(c => c.bar).forEach(c => (max[c.k] = Math.max(1, ...data.map(r => (c.v ? c.v(r) : r[c.k]) || 0))));
    el.innerHTML = `
      <div class="tbl-tools">
        <input type="search" placeholder="Пошук…" value="${esc(st.q)}" aria-label="Пошук у таблиці">
        <span class="muted">${int(data.length)} рядків</span><span class="spacer"></span>
        ${title ? `<span class="tiny">${title}</span>` : ''}
        <button class="btn" data-csv>⬇ CSV</button>
      </div>
      <div class="table-wrap"><table><thead><tr>${cols.map(c => `<th data-k="${c.k}" class="${c.num ? 'num' : ''} ${st.sort === c.k ? 'sorted' : ''}">${esc(c.t)}<span class="arr">${st.sort === c.k ? (st.dir > 0 ? '↑' : '↓') : '↕'}</span></th>`).join('')}</tr></thead>
      <tbody>${view.map((r, i) => `<tr data-i="${i}" class="${onRow ? 'click' : ''} ${rowClass ? rowClass(r) : ''}">${cols.map(c => {
        const v = c.v ? c.v(r) : r[c.k];
        const html = c.fmt ? c.fmt(v, r) : esc(v ?? '—');
        if (c.bar) return `<td class="num"><div class="bc"><span class="track"><span style="width:${Math.max(2, (v || 0) / max[c.k] * 100)}%;background:${typeof c.bar === 'string' ? c.bar : S[0]}"></span></span><span>${html}</span></div></td>`;
        return `<td class="${c.num ? 'num' : ''} ${c.wrap ? 'wrap' : ''}">${html}</td>`;
      }).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" class="muted">Немає даних</td></tr>`}</tbody></table></div>
      <div class="pager"><button class="btn" data-p="-1" ${st.page ? '' : 'disabled'}>←</button><span>${st.page + 1} / ${pages}</span><button class="btn" data-p="1" ${st.page < pages - 1 ? '' : 'disabled'}>→</button></div>`;
    const inp = el.querySelector('input');
    inp.oninput = () => { st.q = inp.value; st.page = 0; const pos = inp.selectionStart; draw(); const n = el.querySelector('input'); n.focus(); n.setSelectionRange(pos, pos); };
    el.querySelectorAll('th').forEach(th => (th.onclick = () => { const k = th.dataset.k; if (st.sort === k) st.dir *= -1; else { st.sort = k; st.dir = -1; } draw(); }));
    el.querySelectorAll('[data-p]').forEach(b => (b.onclick = () => { st.page += +b.dataset.p; draw(); }));
    el.querySelector('[data-csv]').onclick = () => csv(cols, data, st.cfg.file || 'export');
    if (onRow) el.querySelectorAll('tbody tr[data-i]').forEach(tr => (tr.onclick = e => { if (e.target.closest('a')) return; onRow(view[+tr.dataset.i]); }));
  };
  draw();
}
function csv(cols, rows, name) {
  const q = v => { const s = String(v ?? ''); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [cols.map(c => q(c.t)).join(';'), ...rows.map(r => cols.map(c => { const v = c.v ? c.v(r) : r[c.k]; return q(typeof v === 'number' ? String(v).replace('.', ',') : v); }).join(';'))];
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name + '.csv'; a.click(); URL.revokeObjectURL(a.href);
}
const kpi = (label, value, note = '', cls = '', glow) => `<div class="card kpi ${cls}" ${glow ? `style="--glow:${glow}"` : ''}><div class="label">${label}</div><div class="value">${value}</div>${note ? `<div class="note">${note}</div>` : ''}</div>`;
const moneyHtml = v => { const s = money(v, ''); const m = s.match(/^(.*?)\s(млрд|млн|тис)$/); return m ? `${m[1]}<small>${m[2]} грн</small>` : `${s}<small>грн</small>`; };
const idLink = id => `<a href="${prozorro(id)}" target="_blank" rel="noopener">${esc(id)}</a>`;

/* ---------------- aggregates */
function orgStats(ts) {
  const m = new Map();
  for (const t of ts) {
    for (const b of t.bids) {
      let s = m.get(b.o);
      if (!s) { s = { o: b.o, name: ORGS[b.o].name, e: ORGS[b.o].e, tenders: new Set(), wins: 0, sum: 0, drops: [], cats: {}, regions: new Set(), qty: {}, cust: new Set() }; m.set(b.o, s); }
      s.tenders.add(t.i); s.nb = (s.nb || 0) + 1; s.regions.add(t.region);
      if (b.win) {
        s.wins++; s.sum += b.bid || 0; s.cats[t.cat] = (s.cats[t.cat] || 0) + (b.bid || 0); s.cust.add(t.cust);
        if (b.drop > 0) s.drops.push(b.drop);
        if (t.q && t.unit && t.unit !== 'різні' && t.unit !== 'кілька позицій') {
          const share = t.ws && b.bid ? b.bid / t.ws : 1;
          s.qty[t.unit] = (s.qty[t.unit] || 0) + t.q * Math.min(1, share);
        }
      }
    }
  }
  return [...m.values()].map(s => {
    const parts = s.nb;
    const topCat = Object.entries(s.cats).sort((a, b) => b[1] - a[1])[0];
    return { ...s, parts, rate: parts ? Math.min(1, s.wins / parts) : 0, drop: s.drops.length ? s.drops.reduce((a, b) => a + b, 0) / s.drops.length : null, topCat: topCat ? topCat[0] : null, nReg: s.regions.size, nCust: s.cust.size };
  });
}

/* ================================================= VIEWS */
const VIEWS = {
  overview: { title: 'Огляд ринку', sub: 'Закупівлі продуктів харчування (CPV 1589*) на Prozorro: обсяги, групи товарів, ключові замовники та переможці. Усі суми з ПДВ.', filters: true, render: renderOverview },
  market: { title: 'Ринок і динаміка', sub: 'Конкуренція, способи закупівлі, географія, статуси та економія на аукціонах.', filters: true, render: renderMarket },
  players: { title: 'Учасники й переможці', sub: 'Хто бере участь і перемагає: кількість перемог, сума, кількість предмета закупівлі, результативність.', filters: true, render: renderPlayers },
  delivery: { title: 'Періоди поставок', sub: 'Коли діють договори та на які місяці припадають строки поставки.', filters: true, render: renderDelivery },
  registry: { title: 'Реєстр закупівель', sub: 'Усі закупівлі за поточними фільтрами: пошук, сортування, експорт у CSV.', filters: true, render: renderRegistry },
  rations: { title: 'Ринок ДПНП / ПНСП', sub: 'Договори на добові польові набори продуктів та пайки у 2026 р.: частки постачальників, замовники, ціни.', filters: false, render: renderRations },
  digitel: { title: 'ДІДЖИТЕЛ vs конкуренти', sub: 'Результати участі ТОВ «ДІДЖИТЕЛ» за звітом тендерного відділу та ставки конкурентів у спільних лотах.', filters: false, render: renderDigitel },
  ngu: { title: 'НГУ та прогноз 2027', sub: 'Закупівлі пайків Національної гвардії: IV кв. 2025 – 2026, переможці, ціни, сценарії на 2027 рік.', filters: false, render: renderNGU },
  aoz: { title: 'АОЗ · Каталог 2027', sub: 'Закупівлі ДП МОУ «Агенція оборонних закупівель» комплектів продуктів за Каталогом на 2027 рік.', filters: false, render: renderAOZ },
};
let current = 'overview';
const rendered = {};
function show(v) {
  current = v;
  document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  document.querySelectorAll('.view').forEach(s => s.classList.toggle('active', s.id === 'v-' + v));
  $('title').textContent = VIEWS[v].title; $('subtitle').textContent = VIEWS[v].sub;
  $('filters').classList.toggle('hidden', !VIEWS[v].filters);
  $('side').classList.remove('open');
  if (location.hash !== '#' + v) history.replaceState(null, '', '#' + v);
  if (!rendered[v] || VIEWS[v].filters) { VIEWS[v].render(); rendered[v] = true; }
  requestAnimationFrame(() => Object.entries(charts).forEach(([id, c]) => { if ($(id).closest('.view.active')) c.resize(); }));
  window.scrollTo({ top: 0 });
}
function refresh() { VIEWS[current].render(); }

/* ---------------- OVERVIEW */
let ovMetric = 'b';
function renderOverview() {
  const ts = filtered();
  const totalB = sum(ts, t => t.b), totalW = sum(ts, t => t.ws);
  const orgs = orgStats(ts);
  const withBids = ts.filter(t => t.n > 0);
  const avgN = withBids.length ? sum(withBids, t => t.n) / withBids.length : 0;
  const dig = orgs.find(o => o.o === DIG_ORG);
  const ranked = orgs.slice().sort((a, b) => b.sum - a.sum);
  const digRank = dig ? ranked.indexOf(dig) + 1 : null;
  $('ovKpis').innerHTML = [
    kpi('Очікувана вартість', moneyHtml(totalB), `${int(ts.length)} закупівель`, 'hero'),
    kpi('Переможні пропозиції', moneyHtml(totalW), totalB ? `${pct(totalW / totalB)} від очікуваної` : ''),
    kpi('Учасників', int(orgs.length), `${int(orgs.filter(o => o.wins).length)} з перемогами`, '', 'rgba(0,168,136,.18)'),
    kpi('Середня конкуренція', nf1.format(avgN), 'учасників на закупівлю', '', 'rgba(152,135,239,.2)'),
    kpi('ДІДЖИТЕЛ', dig ? moneyHtml(dig.sum) : '—', dig ? `${int(dig.wins)} перемог · ${digRank}-е місце за сумою` : 'немає участі у вибірці', '', 'rgba(231,102,36,.25)'),
  ].join('');

  // monthly stacked
  const months = monthRange(F.from, F.to);
  const cats = CAT_ORDER.filter(c => F.cats.has(c));
  const by = {}; cats.forEach(c => (by[c] = Object.fromEntries(months.map(m => [m, 0]))));
  for (const t of ts) by[t.cat][t.m] += ovMetric === 'b' ? (t.b || 0) : 1;
  const fmtM = ovMetric === 'b' ? money : v => int(v) + ' закуп.';
  chart('ovMonthly', {
    legend: legend({ data: cats }),
    grid: { left: 8, right: 12, top: 56, bottom: 4, containLabel: true },
    tooltip: { ...TT, trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(255,255,255,.04)' } },
      formatter: ps => { const tot = ps.reduce((s, p) => s + (p.value || 0), 0); return `<b>${mLabel(months[ps[0].dataIndex])}</b> · ${fmtM(tot)}<br>` + ps.filter(p => p.value).sort((a, b) => b.value - a.value).map(p => tipRow(p.color, p.seriesName, fmtM(p.value))).join(''); } },
    xAxis: axisCat({ data: months.map(mLabel) }),
    yAxis: axisVal(ovMetric === 'n' ? { axisLabel: { color: INK3, fontSize: 11 } } : {}),
    series: cats.map(c => ({ name: c, type: 'bar', stack: 'a', barMaxWidth: 34, data: months.map(m => by[c][m]), itemStyle: { color: CAT_COLOR[c], borderColor: SURF, borderWidth: 1 }, emphasis: { focus: 'series' } })),
  });
  $('ovMetric').onclick = e => { const b = e.target.closest('button'); if (!b) return; ovMetric = b.dataset.m; [...$('ovMetric').children].forEach(x => x.classList.toggle('on', x === b)); renderOverview(); };

  // categories ranked
  const catSum = cats.map(c => ({ name: c, v: sum(ts.filter(t => t.cat === c), t => t.b), n: ts.filter(t => t.cat === c).length, color: CAT_COLOR[c] })).sort((a, b) => b.v - a.v);
  catSum.forEach(c => (c.tip = `${int(c.n)} закупівель · ${pct(totalB ? c.v / totalB : 0)}`));
  rankChart('ovCats', catSum, { labelW: 175, fmt: v => pct(totalB ? v / totalB : 0) + ' · ' + money(v) });

  // customers
  const cust = [...groupBy(ts, t => t.cust)].map(([k, a]) => ({ name: k, v: sum(a, t => t.b), tip: `${int(a.length)} закупівель` })).sort((a, b) => b.v - a.v).slice(0, 10);
  rankChart('ovCustomers', cust, { labelW: 260 });
  rankChart('ovWinners', ranked.slice(0, 10).map(o => ({ name: o.name, v: o.sum, o: o.o, tip: `${int(o.wins)} перемог з ${int(o.parts)} участей` })), { labelW: 240, highlight: r => r.o === DIG_ORG, onClick: r => openOrg(r.o) });

  // insights
  const byMonth = months.map(m => ({ m, v: sum(ts.filter(t => t.m === m), t => t.b) })).sort((a, b) => b.v - a.v)[0];
  const single = withBids.filter(t => t.n === 1).length;
  const compTs = ts.filter(t => t.type !== DIRECT);
  const li = (ico, html) => `<li><span class="ico">${ico}</span><span>${html}</span></li>`;
  const top = ranked[0];
  $('ovInsights').innerHTML = [
    byMonth && byMonth.v ? li('📅', `Пік оголошень — <b>${mLabel(byMonth.m)}</b>: ${money(byMonth.v)} (${pct(byMonth.v / totalB)} від суми періоду).`) : '',
    catSum[0] ? li('🧺', `Найбільша товарна група — <b>${esc(catSum[0].name)}</b>: ${pct(catSum[0].v / (totalB || 1))} очікуваної вартості, ${int(catSum[0].n)} закупівель.`) : '',
    cust[0] ? li('🏛', `Найбільший замовник — <b>${esc(cust[0].name)}</b>: ${money(cust[0].v)} (${pct(cust[0].v / (totalB || 1))} ринку).`) : '',
    top ? li('🏆', `Лідер за сумою перемог — <b>${esc(top.name)}</b>: ${money(top.sum)}, ${int(top.wins)} перемог (${pct(top.sum / (totalW || 1))} переможних сум).`) : '',
    withBids.length ? li('⚔️', `<b>${pct(single / withBids.length)}</b> закупівель мали лише одного учасника; у конкурентних процедурах (${int(compTs.length)}) у середньому <b>${nf1.format(compTs.filter(t => t.n).length ? sum(compTs, t => t.n) / compTs.filter(t => t.n).length : 0)}</b> учасника.`) : '',
    dig ? li('⭐', `ДІДЖИТЕЛ: <b>${int(dig.wins)}</b> перемог із ${int(dig.parts)} участей (${pct(dig.rate, 0)}), сума ${money(dig.sum)} — <b>${digRank}-е місце</b> серед ${int(ranked.filter(o => o.sum > 0).length)} переможців.`) : '',
  ].join('');
}

/* ---------------- MARKET */
function renderMarket() {
  const ts = filtered();
  // competition
  const buckets = ['1', '2', '3', '4', '5', '6–7', '8+'];
  const bk = n => (n <= 5 ? String(n) : n <= 7 ? '6–7' : '8+');
  const cnt = Object.fromEntries(buckets.map(b => [b, { n: 0, v: 0 }]));
  ts.filter(t => t.n > 0).forEach(t => { cnt[bk(t.n)].n++; cnt[bk(t.n)].v += t.b || 0; });
  chart('mkCompet', {
    grid: { left: 8, right: 12, top: 16, bottom: 24, containLabel: true },
    xAxis: axisCat({ data: buckets, axisLabel: { color: INK2, interval: 0 }, name: 'учасників', nameLocation: 'middle', nameGap: 28, nameTextStyle: { color: INK3 } }),
    yAxis: axisVal({ axisLabel: { color: INK3, fontSize: 11 } }),
    tooltip: { ...TT, trigger: 'item', formatter: p => `<b>${buckets[p.dataIndex]} учасн.</b><br>${int(p.value)} закупівель<br>${money(cnt[buckets[p.dataIndex]].v)}` },
    series: [vbar(S[0], { data: buckets.map(b => cnt[b].n), label: { show: true, position: 'top', color: INK2, fontSize: 11, formatter: p => int(p.value) } })],
  });
  // types
  const types = [...groupBy(ts, t => t.type)].map(([k, a]) => ({ name: k, v: sum(a, t => t.b), tip: `${int(a.length)} закупівель` })).sort((a, b) => b.v - a.v);
  rankChart('mkTypes', types, { labelW: 220, color: S[2] });
  // regions
  const regs = [...groupBy(ts, t => t.region)].map(([k, a]) => ({ name: k, v: sum(a, t => t.b), tip: `${int(a.length)} закупівель · ${int(new Set(a.map(t => t.cust)).size)} замовників` })).sort((a, b) => b.v - a.v).slice(0, 26);
  rankChart('mkRegions', regs, { labelW: 180 });
  // drop by category
  const drops = CAT_ORDER.filter(c => F.cats.has(c)).map(c => {
    const d = []; ts.filter(t => t.cat === c).forEach(t => t.bids.forEach(b => { if (b.win && b.drop > 0) d.push(b.drop); }));
    return { name: c, v: d.length ? d.reduce((a, b) => a + b, 0) / d.length / 100 : 0, color: CAT_COLOR[c], tip: `${int(d.length)} аукціонів зі зниженням` };
  }).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
  rankChart('mkDrop', drops, { labelW: 150, fmt: v => pct(v) });
  // status
  const sts = [...groupBy(ts, t => t.status)].map(([k, a]) => ({ name: k, v: a.length, color: /не відбулась|скасован/.test(k) ? STATUS.critical : /завершено/.test(k) ? S[0] : S[6] })).sort((a, b) => b.v - a.v);
  rankChart('mkStatus', sts, { labelW: 150, fmt: v => int(v) });
  // cpv
  const cpv = [...groupBy(ts, t => t.cpv)].map(([k, a]) => ({ name: k, v: sum(a, t => t.b), tip: `${int(a.length)} закупівель` })).sort((a, b) => b.v - a.v).slice(0, 15);
  rankChart('mkCpv', cpv, { labelW: 320, color: S[6] });
}

/* ---------------- PLAYERS */
let plMetric = 'sum', plUnit = null;
function renderPlayers() {
  const ts = filtered();
  const orgs = orgStats(ts);
  const winners = orgs.filter(o => o.wins);
  const totalW = sum(winners, o => o.sum);
  const top5 = winners.slice().sort((a, b) => b.sum - a.sum).slice(0, 5);
  const hhi = winners.reduce((s, o) => s + Math.pow(o.sum / (totalW || 1) * 100, 2), 0);
  $('plKpis').innerHTML = [
    kpi('Учасників', int(orgs.length), `${int(sum(orgs, o => o.parts))} участей (пропозицій у лотах)`, 'hero'),
    kpi('Переможців', int(winners.length), `${pct(orgs.length ? winners.length / orgs.length : 0)} учасників мають перемоги`),
    kpi('Частка топ-5', pct(sum(top5, o => o.sum) / (totalW || 1)), 'від суми переможних пропозицій', '', 'rgba(231,102,36,.2)'),
    kpi('Концентрація (HHI)', int(hhi), hhi > 2500 ? 'висококонцентрований ринок' : hhi > 1500 ? 'помірна концентрація' : 'конкурентний ринок', '', 'rgba(0,168,136,.18)'),
  ].join('');

  // top chart
  const units = {}; winners.forEach(o => Object.entries(o.qty).forEach(([u, q]) => (units[u] = (units[u] || 0) + q)));
  const unitList = Object.keys(units).sort((a, b) => b.localeCompare(a, 'uk')).sort((a, b) => Object.values(winners).filter(o => o.qty[b]).length - Object.values(winners).filter(o => o.qty[a]).length);
  if (!plUnit || !units[plUnit]) plUnit = unitList.includes('набір') ? 'набір' : unitList[0];
  let items, fmt;
  if (plMetric === 'sum') { items = winners.slice().sort((a, b) => b.sum - a.sum); fmt = money; }
  else if (plMetric === 'wins') { items = winners.slice().sort((a, b) => b.wins - a.wins); fmt = v => int(v) + ' перемог'; }
  else { items = winners.filter(o => o.qty[plUnit]).sort((a, b) => b.qty[plUnit] - a.qty[plUnit]); fmt = v => int(v) + ' ' + plUnit; }
  const val = o => (plMetric === 'sum' ? o.sum : plMetric === 'wins' ? o.wins : o.qty[plUnit]);
  rankChart('plTop', items.slice(0, 15).map(o => ({ name: o.name, v: val(o), o: o.o, tip: `${int(o.wins)} перемог · ${money(o.sum)}` })), { labelW: 230, fmt, highlight: r => r.o === DIG_ORG, onClick: r => openOrg(r.o) });
  const sub = $('plTop').parentElement.querySelector('.sub');
  sub.innerHTML = plMetric === 'sum' ? 'Сума переможних пропозицій, з ПДВ' : plMetric === 'wins' ? 'Кількість виграних лотів / закупівель'
    : `Кількість предмета закупівлі у виграних закупівлях, од. виміру: <select id="plUnit" style="background:var(--surface-2);border:1px solid var(--line-2);border-radius:7px;padding:2px 6px">${unitList.map(u => `<option ${u === plUnit ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select>`;
  const us = $('plUnit'); if (us) us.onchange = e => { plUnit = e.target.value; renderPlayers(); };
  $('plMetric').onclick = e => { const b = e.target.closest('button'); if (!b) return; plMetric = b.dataset.m; [...$('plMetric').children].forEach(x => x.classList.toggle('on', x === b)); renderPlayers(); };

  // scatter
  const sc = orgs.filter(o => o.parts >= 3);
  const maxS = Math.max(1, ...sc.map(o => o.sum));
  const pt = o => ({ value: [o.parts, o.rate * 100, o.sum], name: o.name, o: o.o, symbolSize: 6 + Math.sqrt(o.sum / maxS) * 34 });
  const c = chart('plScatter', {
    grid: { left: 8, right: 16, top: 30, bottom: 26, containLabel: true },
    legend: legend({ data: ['Учасники', 'ДІДЖИТЕЛ'] }),
    xAxis: { type: 'log', name: 'участей', nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: INK3 }, axisLine: { lineStyle: { color: AXIS } }, splitLine: { lineStyle: { color: GRID } }, axisLabel: { color: INK3, fontSize: 11 } },
    yAxis: axisVal({ max: 100, axisLabel: { color: INK3, fontSize: 11, formatter: v => v + '%' } }),
    tooltip: { ...TT, trigger: 'item', formatter: p => `<b>${esc(p.name)}</b><br>Участей: ${int(p.value[0])}<br>Перемог: ${nf1.format(p.value[1])}%<br>Сума: ${money(p.value[2])}` },
    series: [
      { name: 'Учасники', type: 'scatter', data: sc.filter(o => o.o !== DIG_ORG).map(pt), itemStyle: { color: S[0], opacity: .7, borderColor: SURF, borderWidth: 2 }, emphasis: { itemStyle: { opacity: 1 } } },
      { name: 'ДІДЖИТЕЛ', type: 'scatter', data: sc.filter(o => o.o === DIG_ORG).map(pt), itemStyle: { color: DIG, borderColor: SURF, borderWidth: 2 }, label: { show: true, position: 'right', color: INK, fontWeight: 700, formatter: 'ДІДЖИТЕЛ' } },
    ],
  });
  c.off('click'); c.on('click', p => openOrg(p.data.o));

  table('plTable', {
    file: 'uchasnyky', sort: 'sum', rows: orgs, pageSize: 20, onRow: r => openOrg(r.o), rowClass: r => (r.o === DIG_ORG ? 'me' : ''),
    cols: [
      { k: 'name', t: 'Учасник', fmt: v => `<b>${esc(short(v, 48))}</b>` },
      { k: 'e', t: 'ЄДРПОУ' },
      { k: 'parts', t: 'Участей (лотів)', num: true, fmt: int },
      { k: 'wins', t: 'Перемог', num: true, fmt: int },
      { k: 'rate', t: '% перемог', num: true, fmt: v => pct(v, 0) },
      { k: 'sum', t: 'Сума перемог, грн', num: true, bar: S[0], fmt: v => money(v, '') },
      { k: 'drop', t: 'Сер. падіння', num: true, fmt: v => (v == null ? '—' : nf1.format(v) + '%') },
      { k: 'topCat', t: 'Основна група', fmt: v => (v ? `<span class="dot" style="background:${CAT_COLOR[v]}"></span>${esc(v)}` : '—') },
      { k: 'nCust', t: 'Замовників', num: true, fmt: int },
      { k: 'nReg', t: 'Регіонів', num: true, fmt: int },
    ],
  });
}

/* ---------------- ORG DRAWER */
function openOrg(oi) {
  const o = ORGS[oi]; if (!o) return;
  const ts = filtered().filter(t => t.bids.some(b => b.o === oi));
  const st = orgStats(ts).find(s => s.o === oi) || { parts: 0, wins: 0, sum: 0, rate: 0, qty: {} };
  const rows = ts.map(t => {
    const mine = t.bids.filter(x => x.o === oi), won = mine.filter(x => x.win);
    const best = won[0] || mine.find(x => x.code === 3) || mine[0];
    return { ...t, myBid: won.length ? sum(won, x => x.bid) : sum(mine, x => x.bid), myWin: won.length > 0, myCode: best.code, myLots: mine.length, rivals: new Set(t.bids.filter(x => x.o !== oi).map(x => x.o)).size };
  });
  const qty = Object.entries(st.qty || {}).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([u, q]) => `${int(q)} ${u}`).join(' · ') || '—';
  $('drawerBody').innerHTML = `
    <div class="tiny">Профіль учасника${o.e ? ' · ЄДРПОУ ' + o.e : ''}</div>
    <h2>${esc(o.name)}</h2>
    <div class="kpis" style="margin-top:14px">
      ${kpi('Участей', int(st.parts), 'за поточними фільтрами', 'hero')}
      ${kpi('Перемог', int(st.wins), pct(st.rate, 0) + ' результативність')}
      ${kpi('Сума перемог', moneyHtml(st.sum), 'з ПДВ')}
      ${kpi('Кількість предмета', `<span style="font-size:17px">${qty}</span>`, 'у виграних закупівлях')}
    </div>
    <div class="grid">
      <div class="card c7"><h3>Перемоги за місяцями</h3><div class="chart short" id="drMonthly"></div></div>
      <div class="card c5"><h3>Товарні групи</h3><div class="chart short" id="drCats"></div></div>
      <div class="card c12"><h3>Основні замовники</h3><div class="chart short" id="drCust"></div></div>
      <div class="card c12"><h3>Закупівлі</h3><div id="drTable"></div></div>
    </div>`;
  $('drawer').classList.add('open'); $('drawerBg').classList.add('open'); $('drawer').setAttribute('aria-hidden', 'false');
  const months = monthRange(F.from, F.to);
  const winsM = Object.fromEntries(months.map(m => [m, 0])), partsM = Object.fromEntries(months.map(m => [m, 0]));
  rows.forEach(r => { partsM[r.m]++; if (r.myWin) winsM[r.m] += r.myBid || 0; });
  setTimeout(() => {
    chart('drMonthly', {
      grid: { left: 8, right: 8, top: 10, bottom: 4, containLabel: true },
      tooltip: { ...TT, trigger: 'axis', formatter: ps => `<b>${mLabel(months[ps[0].dataIndex])}</b><br>Перемоги: ${money(ps[0].value)}<br>Участей: ${int(partsM[months[ps[0].dataIndex]])}` },
      xAxis: axisCat({ data: months.map(mLabel) }), yAxis: axisVal(),
      series: [vbar(oi === DIG_ORG ? DIG : S[0], { data: months.map(m => winsM[m]) })],
    });
    rankChart('drCats', Object.entries(st.cats || {}).map(([k, v]) => ({ name: k, v, color: CAT_COLOR[k] })).sort((a, b) => b.v - a.v), { labelW: 130 });
    const cust = [...groupBy(rows.filter(r => r.myWin), r => r.cust)].map(([k, a]) => ({ name: k, v: sum(a, r => r.myBid), tip: `${a.length} перемог` })).sort((a, b) => b.v - a.v).slice(0, 6);
    rankChart('drCust', cust, { labelW: 320, color: S[2] });
    table('drTable', {
      file: 'uchasnyk', sort: 'd', rows, pageSize: 12,
      cols: [
        { k: 'd', t: 'Дата', fmt: dLabel },
        { k: 'id', t: 'ID', fmt: idLink },
        { k: 'cust', t: 'Замовник', wrap: true, fmt: v => esc(short(v, 60)) },
        { k: 'item', t: 'Предмет', wrap: true, fmt: v => esc(short(v, 70)) },
        { k: 'myBid', t: 'Пропозиція', num: true, fmt: v => money(v, '') },
        { k: 'myLots', t: 'Лотів', num: true, fmt: int },
        { k: 'myCode', t: 'Результат', fmt: v => (v === 1 || v === 2 ? '<span class="badge good">перемога</span>' : v === 3 ? '<span class="badge bad">дискваліфіковано</span>' : v === 4 ? '<span class="badge">не розглядався</span>' : '<span class="badge warn">інше</span>') },
        { k: 'rivals', t: 'Суперників', num: true, fmt: int },
      ],
    });
  }, 60);
}
function closeDrawer() { $('drawer').classList.remove('open'); $('drawerBg').classList.remove('open'); $('drawer').setAttribute('aria-hidden', 'true'); }

/* ---------------- DELIVERY */
function renderDelivery() {
  const ts = filtered().filter(t => t.ws && t.cs && t.cend && t.cend >= t.cs);
  // active contracts spread by month
  const all = {};
  const dayMs = 864e5;
  for (const t of ts) {
    const a = new Date(t.cs), b = new Date(t.cend);
    const days = Math.max(1, (b - a) / dayMs + 1);
    if (days > 1100) continue;
    for (const m of monthRange(t.cs.slice(0, 7), t.cend.slice(0, 7))) {
      const ms = new Date(m + '-01'), me = new Date(+ms.getFullYear(), ms.getMonth() + 1, 0);
      const ov = (Math.min(+me, +b) - Math.max(+ms, +a)) / dayMs + 1;
      if (ov > 0) { all[m] = all[m] || {}; all[m][t.cat] = (all[m][t.cat] || 0) + t.ws * ov / days; }
    }
  }
  const ms = Object.keys(all).sort().filter(m => m >= '2025-06' && m <= '2027-12');
  const cats = CAT_ORDER.filter(c => F.cats.has(c));
  chart('dvActive', {
    legend: legend({ data: cats }),
    grid: { left: 8, right: 12, top: 56, bottom: 4, containLabel: true },
    tooltip: { ...TT, trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(255,255,255,.04)' } }, formatter: ps => `<b>${mLabel(ms[ps[0].dataIndex])}</b> · ${money(ps.reduce((s, p) => s + (p.value || 0), 0))}<br>` + ps.filter(p => p.value > 0).sort((a, b) => b.value - a.value).map(p => tipRow(p.color, p.seriesName, money(p.value))).join('') },
    xAxis: axisCat({ data: ms.map(mLabel) }), yAxis: axisVal(),
    series: cats.map(c => ({ name: c, type: 'bar', stack: 'a', barMaxWidth: 34, data: ms.map(m => (all[m] && all[m][c]) || 0), itemStyle: { color: CAT_COLOR[c], borderColor: SURF, borderWidth: 1 } })),
  });

  // heatmap rations delivery (not filtered)
  const recs = [];
  D.rations.contracts.forEach(c => { if (c.till && c.sum && c.grp !== 'НГУ') recs.push({ g: c.grp, m: c.till.slice(0, 7), v: c.sum }); });
  D.ngu.lots.forEach(l => { if (l.till && l.sum) recs.push({ g: 'НГУ', m: l.till.slice(0, 7), v: l.sum }); });
  const hm = [...new Set(recs.map(r => r.m))].sort();
  const months = hm.length ? monthRange(hm[0], hm[hm.length - 1]) : [];
  const groups = [...groupBy(recs, r => r.g)].map(([g, a]) => ({ g, v: sum(a, r => r.v) })).sort((a, b) => a.v - b.v).map(x => x.g);
  const cell = {}; recs.forEach(r => { const k = r.g + '|' + r.m; cell[k] = (cell[k] || 0) + r.v; });
  const hdata = []; groups.forEach((g, y) => months.forEach((m, x) => { const v = cell[g + '|' + m]; if (v) hdata.push([x, y, +(v / 1e6).toFixed(1)]); }));
  chart('dvHeat', {
    grid: { left: 8, right: 16, top: 10, bottom: 56, containLabel: true },
    tooltip: { ...TT, trigger: 'item', formatter: p => `<b>${esc(groups[p.value[1]])}</b> · ${mLabel(months[p.value[0]])}<br>${nf1.format(p.value[2])} млн грн` },
    xAxis: axisCat({ data: months.map(mLabel), splitArea: { show: false } }),
    yAxis: axisCat({ data: groups, axisLine: { show: false } }),
    visualMap: { min: 0, max: Math.max(1, ...hdata.map(d => d[2])), calculable: false, orient: 'horizontal', left: 'center', bottom: 0, itemWidth: 12, itemHeight: 200, text: ['більше', 'менше'], textStyle: { color: INK3 }, inRange: { color: ['#1d2a3f', '#1757ac', '#257de0', '#6aabf1', '#b6d5f8'] } },
    series: [{ type: 'heatmap', data: hdata, itemStyle: { borderColor: SURF, borderWidth: 2, borderRadius: 4 }, label: { show: true, color: '#fff', fontSize: 10.5, formatter: p => (p.value[2] >= 1 ? nf0.format(p.value[2]) : '') }, emphasis: { itemStyle: { borderColor: INK, borderWidth: 1 } } }],
  });

  // durations
  const bins = [['до 30', 0, 30], ['31–90', 31, 90], ['91–180', 91, 180], ['181–270', 181, 270], ['271–365', 271, 365], ['понад рік', 366, 1e9]];
  const dur = bins.map(() => ({ n: 0, v: 0 }));
  ts.forEach(t => { const d = (new Date(t.cend) - new Date(t.cs)) / dayMs; const i = bins.findIndex(b => d >= b[1] - 1 && d <= b[2]); if (i >= 0) { dur[i].n++; dur[i].v += t.ws; } });
  chart('dvDur', {
    grid: { left: 8, right: 12, top: 16, bottom: 26, containLabel: true },
    xAxis: axisCat({ data: bins.map(b => b[0]), axisLabel: { color: INK2, interval: 0 }, name: 'днів', nameLocation: 'middle', nameGap: 28, nameTextStyle: { color: INK3 } }),
    yAxis: axisVal({ axisLabel: { color: INK3, fontSize: 11 } }),
    tooltip: { ...TT, trigger: 'item', formatter: p => `<b>${bins[p.dataIndex][0]} днів</b><br>${int(dur[p.dataIndex].n)} договорів<br>${money(dur[p.dataIndex].v)}` },
    series: [vbar(S[2], { data: dur.map(x => x.n), label: { show: true, position: 'top', color: INK2, fontSize: 11, formatter: p => int(p.value) } })],
  });

  // gantt — найбільші переможні пропозиції (договори)
  const deals = [];
  ts.forEach(t => t.bids.forEach(b => { if (b.win && b.bid) deals.push({ t, o: b.o, v: b.bid }); }));
  const top = deals.sort((a, b) => b.v - a.v).slice(0, 25).reverse();
  chart('dvGantt', {
    grid: { left: 8, right: 24, top: 10, bottom: 4, containLabel: true },
    xAxis: { type: 'time', axisLine: { lineStyle: { color: AXIS } }, splitLine: { lineStyle: { color: GRID } }, axisLabel: { color: INK3, fontSize: 11, formatter: v => mLabel(new Date(v).toISOString().slice(0, 7)) } },
    yAxis: axisCat({ data: top.map(x => short(ORGS[x.o].name, 30) + ' · ' + moneyShort(x.v)), axisLine: { show: false } }),
    tooltip: { ...TT, trigger: 'item', formatter: p => { const x = top[p.value[0]], t = x.t; return `<b>${esc(ORGS[x.o].name)}</b><br>${esc(short(t.cust, 70))}<br>${esc(short(t.item, 80))}<br>${dLabel(t.cs)} → ${dLabel(t.cend)}<br><b>${money(x.v)}</b>`; } },
    series: [{
      type: 'custom', encode: { x: [1, 2], y: 0 },
      data: top.map((x, i) => ({ value: [i, +new Date(x.t.cs), +new Date(x.t.cend) + 864e5], itemStyle: { color: x.o === DIG_ORG ? DIG : CAT_COLOR[x.t.cat] } })),
      renderItem: (params, api) => {
        const y = api.value(0), s = api.coord([api.value(1), y]), e = api.coord([api.value(2), y]);
        const h = api.size([0, 1])[1] * 0.56;
        return { type: 'rect', shape: { x: s[0], y: s[1] - h / 2, width: Math.max(3, e[0] - s[0]), height: h, r: 4 }, style: { fill: api.visual('color') } };
      },
    }],
  });
}

/* ---------------- REGISTRY */
function renderRegistry() {
  const ts = filtered();
  table('rgTable', {
    file: 'reiestr', sort: 'd', rows: ts, pageSize: 30, title: 'ID веде на prozorro.gov.ua',
    cols: [
      { k: 'd', t: 'Дата', fmt: dLabel },
      { k: 'id', t: 'ID закупівлі', fmt: idLink },
      { k: 'cust', t: 'Замовник', wrap: true, fmt: v => esc(short(v, 70)) },
      { k: 'item', t: 'Предмет', wrap: true, fmt: v => esc(short(v, 80)) },
      { k: 'cat', t: 'Група', fmt: v => `<span class="dot" style="background:${CAT_COLOR[v]}"></span>${esc(v)}` },
      { k: 'region', t: 'Регіон', fmt: v => esc(v.replace(' область', ' обл.')) },
      { k: 'type', t: 'Процедура', fmt: v => esc(short(v, 30)) },
      { k: 'status', t: 'Статус', fmt: v => `<span class="badge ${/завершено/.test(v) ? 'good' : /не відбулась|скасован/.test(v) ? 'bad' : 'info'}">${esc(v)}</span>` },
      { k: 'q', t: 'К-сть', num: true, fmt: (v, r) => (v ? int(v) + ' ' + esc(r.unit === 'кілька позицій' ? 'поз.' : r.unit) : '—') },
      { k: 'b', t: 'Очікувана, грн', num: true, fmt: v => money(v, '') },
      { k: 'n', t: 'Учасн.', num: true, fmt: int },
      { k: 'wn', t: 'Переможець', v: r => (r.w >= 0 ? ORGS[r.w].name : null), fmt: (v, r) => (v ? `<a href="#" data-org="${r.w}">${esc(short(v, 40))}</a>` : '—') },
      { k: 'ws', t: 'Сума переможця', num: true, fmt: v => money(v, '') },
    ],
  });
  $('rgTable').onclick = e => { const a = e.target.closest('[data-org]'); if (a) { e.preventDefault(); openOrg(+a.dataset.org); } };
}

/* ---------------- RATIONS */
function renderRations() {
  const cs = D.rations.contracts;
  const total = sum(cs, c => c.sum);
  const bySup = [...groupBy(cs, c => c.sup)].map(([k, a]) => ({ name: k, v: sum(a, c => c.sum), n: a.length, qty: sum(a, c => c.qty), isDig: /ДІДЖИТЕЛ/i.test(k) })).sort((a, b) => b.v - a.v);
  const dig = bySup.find(s => s.isDig) || { v: 0, n: 0, qty: 0 };
  const dpnp = cs.filter(c => c.prod === 'ДПНП' && c.price > 150 && c.price < 800);
  const avgP = sum(dpnp, c => c.price * (c.qty || 1)) / (sum(dpnp, c => c.qty || 1) || 1);
  const digP = dpnp.filter(c => /ДІДЖИТЕЛ/i.test(c.sup));
  $('raKpis').innerHTML = [
    kpi('Сума договорів 2026', moneyHtml(total), `${int(cs.length)} договорів · ${int(bySup.length)} постачальників`, 'hero'),
    kpi('Частка ДІДЖИТЕЛ', pct(dig.v / (total || 1)), `${int(dig.n)} договорів · ${money(dig.v)}`, '', 'rgba(231,102,36,.25)'),
    kpi('Пайків за договорами', int(sum(cs, c => c.qty)), `ДІДЖИТЕЛ: ${int(dig.qty)}`),
    kpi('Середня ціна ДПНП', moneyHtml(avgP), `ДІДЖИТЕЛ: ${money(sum(digP, c => c.price * (c.qty || 1)) / (sum(digP, c => c.qty || 1) || 1))}`, '', 'rgba(0,168,136,.18)'),
  ].join('');
  rankChart('raShares', bySup.slice(0, 15).map(s => ({ ...s, tip: `${s.n} договорів · ${pct(s.v / total)} ринку${s.qty ? ' · ' + int(s.qty) + ' пайків' : ''}` })), { labelW: 230, highlight: r => r.isDig, fmt: v => money(v) + ' · ' + pct(v / total) });
  const groups = [...groupBy(cs, c => c.grp)].map(([k, a]) => ({ name: k, v: sum(a, c => c.sum), tip: `${a.length} договорів` })).sort((a, b) => b.v - a.v);
  rankChart('raGroups', groups, { labelW: 120, color: S[2] });

  const pts = dpnp.filter(c => c.till || c.sign);
  const maxQ = Math.max(1, ...pts.map(c => c.qty || 0));
  const mk = c => ({ value: [c.till || c.sign, c.price, c.qty], name: c.sup, c, symbolSize: 7 + Math.sqrt((c.qty || 0) / maxQ) * 30 });
  chart('raPrice', {
    legend: legend({ data: ['ДІДЖИТЕЛ', 'Інші постачальники'] }),
    grid: { left: 8, right: 20, top: 40, bottom: 4, containLabel: true },
    xAxis: { type: 'time', axisLine: { lineStyle: { color: AXIS } }, splitLine: { show: false }, axisLabel: { color: INK3, fontSize: 11, formatter: v => mLabel(new Date(v).toISOString().slice(0, 7)) } },
    yAxis: axisVal({ scale: true, axisLabel: { color: INK3, fontSize: 11, formatter: v => v + ' грн' } }),
    tooltip: { ...TT, trigger: 'item', formatter: p => { const c = p.data.c; return `<b>${esc(c.sup)}</b><br>${esc(c.cust)}<br>Ціна: <b>${nf2.format(c.price)} грн</b> · ${int(c.qty)} пайків<br>Сума: ${money(c.sum)}<br>Поставка до: ${dLabel(c.till)}`; } },
    series: [
      { name: 'Інші постачальники', type: 'scatter', data: pts.filter(c => !/ДІДЖИТЕЛ/i.test(c.sup)).map(mk), itemStyle: { color: S[0], opacity: .75, borderColor: SURF, borderWidth: 2 } },
      { name: 'ДІДЖИТЕЛ', type: 'scatter', data: pts.filter(c => /ДІДЖИТЕЛ/i.test(c.sup)).map(mk), itemStyle: { color: DIG, opacity: .9, borderColor: SURF, borderWidth: 2 } },
    ],
  });
  table('raTable', {
    file: 'dogovory-dpnp', sort: 'sum', rows: cs, pageSize: 15, rowClass: r => (/ДІДЖИТЕЛ/i.test(r.sup) ? 'me' : ''),
    cols: [
      { k: 'id', t: 'ID закупівлі', fmt: idLink },
      { k: 'cust', t: 'Замовник', wrap: true },
      { k: 'grp', t: 'Група' },
      { k: 'prod', t: 'Продукт' },
      { k: 'sup', t: 'Постачальник', fmt: v => `<b>${esc(v)}</b>` },
      { k: 'sum', t: 'Сума, грн', num: true, bar: S[0], fmt: v => money(v, '') },
      { k: 'qty', t: 'Пайків', num: true, fmt: int },
      { k: 'price', t: 'Ціна/од.', num: true, fmt: v => (v ? nf2.format(v) : '—') },
      { k: 'sign', t: 'Підписано', fmt: dLabel },
      { k: 'till', t: 'Поставка до', fmt: dLabel },
      { k: 'st', t: 'Статус', fmt: v => `<span class="badge ${/Розірван/i.test(v) ? 'bad' : /Завершен/i.test(v) ? 'good' : 'info'}">${esc(v)}</span>` },
    ],
  });
}

/* ---------------- DIGITEL */
function renderDigitel() {
  const dept = D.dept;
  const part = dept.filter(r => r.part === 'ТАК');
  const resOrder = ['Перемога', '2-ге місце і нижче', 'Невідповідність кваліфікації', 'Не проходимо за бюджетом', 'Аналіз ринку'];
  const resColor = { 'Перемога': STATUS.good, '2-ге місце і нижче': S[0], 'Невідповідність кваліфікації': STATUS.critical, 'Не проходимо за бюджетом': STATUS.serious, 'Аналіз ринку': GRAY };
  const resCnt = resOrder.map(r => ({ name: r, v: part.filter(x => x.res === r).length, color: resColor[r] }));
  const wins = resCnt[0].v, decided = resCnt[0].v + resCnt[1].v + resCnt[2].v;
  const bids = D.rations.bids;
  const digBids = bids.filter(b => b.who === 'ДІДЖИТЕЛ');
  const winSum = sum(digBids.filter(b => b.res === 'Перемога'), b => b.bid);
  const lost = digBids.filter(b => b.res === '2-ге місце і нижче');
  // gap to the best competitor in lots lost
  const gaps = lost.map(b => { const rivals = bids.filter(x => x.lot === b.lot && x.who !== 'ДІДЖИТЕЛ' && x.bid); if (!rivals.length) return null; const best = Math.min(...rivals.map(x => x.bid)); return (b.bid - best) / b.bid; }).filter(v => v != null && v > 0);
  $('dgKpis').innerHTML = [
    kpi('Тендерів з участю', int(part.length), `${int(dept.length)} розглянуто · ${int(dept.filter(r => r.part === 'НІ').length)} відмов від участі`, 'hero'),
    kpi('Перемог', int(wins), `${pct(decided ? wins / decided : 0, 0)} від тендерів із результатом`, '', 'rgba(10,172,35,.22)'),
    kpi('Сума виграних лотів 2026', moneyHtml(winSum), `${int(digBids.filter(b => b.res === 'Перемога').length)} лотів у ставках 2026`, '', 'rgba(231,102,36,.25)'),
    kpi('Програли за ціною', pct(median(gaps)), `медіанний розрив до найкращої ставки конкурента у ${int(gaps.length)} лотах`, '', 'rgba(51,140,237,.2)'),
    kpi('Не пройшли кваліфікацію', int(resCnt[2].v), 'головна причина втрат — розібрати вимоги ТД', '', 'rgba(220,60,61,.22)'),
  ].join('');
  rankChart('dgRes', resCnt.filter(r => r.v).sort((a, b) => b.v - a.v), { labelW: 190, fmt: v => int(v) + ' · ' + pct(v / (part.length || 1), 0) });

  // monthly
  const ms = [...new Set(part.map(r => r.d && r.d.slice(0, 7)).filter(Boolean))].sort();
  const months = ms.length ? monthRange(ms[0], ms[ms.length - 1]) : [];
  const ser = ['Перемога', '2-ге місце і нижче', 'Невідповідність кваліфікації', 'Інше'];
  const sc = { 'Перемога': STATUS.good, '2-ге місце і нижче': S[0], 'Невідповідність кваліфікації': STATUS.critical, 'Інше': GRAY };
  const bucket = r => (ser.includes(r.res) ? r.res : 'Інше');
  chart('dgMonthly', {
    legend: legend({ data: ser }),
    grid: { left: 8, right: 12, top: 40, bottom: 4, containLabel: true },
    tooltip: { ...TT, trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(255,255,255,.04)' } }, formatter: ps => `<b>${mLabel(months[ps[0].dataIndex])}</b><br>` + ps.filter(p => p.value).map(p => tipRow(p.color, p.seriesName, int(p.value))).join('') },
    xAxis: axisCat({ data: months.map(mLabel) }), yAxis: axisVal({ axisLabel: { color: INK3, fontSize: 11 }, minInterval: 1 }),
    series: ser.map(s => ({ name: s, type: 'bar', stack: 'a', barMaxWidth: 26, data: months.map(m => part.filter(r => r.d && r.d.startsWith(m) && bucket(r) === s).length), itemStyle: { color: sc[s], borderColor: SURF, borderWidth: 1 } })),
  });

  // head-to-head
  const comp = [...groupBy(bids.filter(b => b.who !== 'ДІДЖИТЕЛ' && b.diff != null), b => b.who)].map(([k, a]) => ({
    name: k, n: a.length, cheaper: a.filter(b => b.diff < 0).length, dearer: a.filter(b => b.diff >= 0).length, avg: a.reduce((s, b) => s + b.diff, 0) / a.length,
  })).sort((a, b) => b.n - a.n).slice(0, 14);
  const rows = comp.slice().reverse();
  chart('dgH2H', {
    legend: legend({ data: ['Дешевше за ДІДЖИТЕЛ', 'Дорожче за ДІДЖИТЕЛ'] }),
    grid: { left: 8, right: 30, top: 36, bottom: 4, containLabel: true },
    tooltip: { ...TT, trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(255,255,255,.04)' } }, formatter: ps => { const r = rows[ps[0].dataIndex]; return `<b>${esc(r.name)}</b><br>Спільних лотів: ${r.n}<br>` + ps.map(p => tipRow(p.color, p.seriesName, p.value)).join('') + `<br>Середній розрив: ${pct(r.avg)}`; } },
    xAxis: axisVal({ axisLabel: { color: INK3, fontSize: 11 }, minInterval: 1 }),
    yAxis: axisCat({ data: rows.map(r => r.name), axisLine: { show: false } }),
    series: [
      { name: 'Дешевше за ДІДЖИТЕЛ', type: 'bar', stack: 'a', barMaxWidth: 18, data: rows.map(r => r.cheaper), itemStyle: { color: S[7], borderColor: SURF, borderWidth: 1 } },
      { name: 'Дорожче за ДІДЖИТЕЛ', type: 'bar', stack: 'a', barMaxWidth: 18, data: rows.map(r => r.dearer), itemStyle: { color: S[0], borderColor: SURF, borderWidth: 1, borderRadius: [0, 4, 4, 0] } },
    ],
  });
  const g = comp.slice().sort((a, b) => a.avg - b.avg);
  const grows = g.slice().reverse();
  chart('dgGap', {
    grid: { left: 8, right: 54, top: 6, bottom: 4, containLabel: true },
    tooltip: { ...TT, trigger: 'item', formatter: p => `<b>${esc(grows[p.dataIndex].name)}</b><br>Середній розрив: ${pct(p.value / 100, 2)}<br>${grows[p.dataIndex].n} спільних лотів` },
    xAxis: axisVal({ axisLabel: { color: INK3, fontSize: 11, formatter: v => v + '%' } }),
    yAxis: axisCat({ data: grows.map(r => r.name), axisLine: { show: false }, axisLabel: { color: INK2, fontSize: 11.5 } }),
    series: [{ type: 'bar', barMaxWidth: 16, data: grows.map(r => ({ value: +(r.avg * 100).toFixed(2), itemStyle: { color: r.avg < 0 ? S[7] : S[0], borderRadius: r.avg < 0 ? [4, 0, 0, 4] : [0, 4, 4, 0] } })), label: { show: true, position: 'right', color: INK2, fontSize: 11, formatter: p => (p.value > 0 ? '+' : '') + nf1.format(p.value) + '%' } }],
  });
  const resBadge = v => !v ? '—' : `<span class="badge ${v === 'Перемога' ? 'good' : v === 'Невідповідність кваліфікації' ? 'bad' : v === '2-ге місце і нижче' ? 'info' : 'warn'}">${esc(v)}</span>`;
  table('dgTable', {
    file: 'tendernyi-viddil', sort: 'd', rows: dept, pageSize: 15,
    cols: [
      { k: 'd', t: 'Подання', fmt: dLabel },
      { k: 'cust', t: 'Замовник', wrap: true, fmt: v => esc(short(v, 70)) },
      { k: 'name', t: 'Предмет', wrap: true, fmt: v => esc(short(v, 60)) },
      { k: 'qty', t: 'К-сть', num: true, fmt: int },
      { k: 'exp', t: 'Очікувана', fmt: v => esc(short(v, 26)) },
      { k: 'part', t: 'Участь', fmt: v => `<span class="badge ${v === 'ТАК' ? 'good' : ''}">${esc(v)}</span>` },
      { k: 'res', t: 'Результат', fmt: resBadge },
      { k: 'url', t: 'Посилання', fmt: v => (v && v.startsWith('http') ? `<a href="${esc(v)}" target="_blank" rel="noopener">відкрити ↗</a>` : '—') },
    ],
  });
}

/* ---------------- NGU */
function renderNGU() {
  const L = D.ngu.lots;
  const withC = L.filter(l => l.sum);
  const failed = L.filter(l => /не відбув|скасов/i.test(l.st || ''));
  $('nguKpis').innerHTML = [
    kpi('Лотів НГУ', int(L.length), `${int(new Set(L.map(l => l.id)).size)} закупівель · ${int(new Set(L.map(l => l.cust)).size)} замовників`, 'hero'),
    kpi('З договором', int(withC.length), `${pct(withC.length / L.length, 0)} лотів`, '', 'rgba(10,172,35,.2)'),
    kpi('Сума договорів', moneyHtml(sum(withC, l => l.sum)), `очікувана всіх лотів: ${money(sum(L, l => l.exp))}`),
    kpi('Оплачено за звітами', moneyHtml(sum(L, l => l.paid)), pct(sum(L, l => l.paid) / (sum(withC, l => l.sum) || 1), 0) + ' від суми договорів', '', 'rgba(0,168,136,.18)'),
    kpi('Не відбулись', int(failed.length), pct(failed.length / L.length, 0) + ' лотів', '', 'rgba(220,60,61,.22)'),
  ].join('');
  const qs = [...new Set(L.map(l => l.q))].sort((a, b) => a.slice(3).localeCompare(b.slice(3)) || a.localeCompare(b));
  chart('nguQ', {
    legend: legend({ data: ['З договором', 'Без договору'] }),
    grid: { left: 8, right: 12, top: 40, bottom: 4, containLabel: true },
    tooltip: { ...TT, trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(255,255,255,.04)' } }, formatter: ps => `<b>${ps[0].name}</b><br>` + ps.map(p => tipRow(p.color, p.seriesName, money(p.value))).join('') },
    xAxis: axisCat({ data: qs, axisLabel: { color: INK2, interval: 0 } }), yAxis: axisVal(),
    series: [
      { name: 'З договором', type: 'bar', stack: 'a', barMaxWidth: 46, data: qs.map(q => sum(L.filter(l => l.q === q && l.sum), l => l.exp)), itemStyle: { color: S[0], borderColor: SURF, borderWidth: 1 } },
      { name: 'Без договору', type: 'bar', stack: 'a', barMaxWidth: 46, data: qs.map(q => sum(L.filter(l => l.q === q && !l.sum), l => l.exp)), itemStyle: { color: GRAY, borderColor: SURF, borderWidth: 1, borderRadius: [4, 4, 0, 0] } },
    ],
  });
  const fc = D.ngu.forecast;
  chart('nguF', {
    grid: { left: 8, right: 12, top: 26, bottom: 4, containLabel: true },
    tooltip: { ...TT, trigger: 'item', formatter: p => { const f = fc[p.dataIndex]; return `<b>${esc(f.sc)}</b><br>${money(f.sum)}<br>${int(f.norms)} добових норм × ${nf2.format(f.price)} грн<br><span class="tiny">${esc(f.logic)}</span>`; } },
    xAxis: axisCat({ data: fc.map(f => f.sc) }), yAxis: axisVal(),
    series: [vbar(S[0], { barMaxWidth: 64, data: fc.map((f, i) => ({ value: f.sum, itemStyle: { color: [S[7], S[0], S[2]][i], borderRadius: [4, 4, 0, 0] } })), label: { show: true, position: 'top', color: INK, fontWeight: 700, formatter: p => money(p.value) } })],
  });
  const win = [...groupBy(withC.filter(l => l.win), l => l.win)].map(([k, a]) => ({ name: k, sum: sum(a, l => l.sum), paid: sum(a, l => l.paid), n: a.length })).sort((a, b) => b.sum - a.sum).slice(0, 12).reverse();
  chart('nguW', {
    legend: legend({ data: ['Сума договорів', 'Оплачено'] }),
    grid: { left: 8, right: 30, top: 36, bottom: 4, containLabel: true },
    tooltip: { ...TT, trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(255,255,255,.04)' } }, formatter: ps => { const r = win[ps[0].dataIndex]; return `<b>${esc(r.name)}</b> · ${r.n} лотів<br>` + ps.map(p => tipRow(p.color, p.seriesName, money(p.value))).join('') + `<br>Виконання: ${pct(r.paid / (r.sum || 1), 0)}`; } },
    xAxis: axisVal(), yAxis: axisCat({ data: win.map(r => r.name), axisLine: { show: false }, axisLabel: { color: INK2, width: 180, overflow: 'truncate' } }),
    series: [
      hbar(S[0], { name: 'Сума договорів', barMaxWidth: 12, barGap: '20%', data: win.map(r => r.sum) }),
      hbar(S[2], { name: 'Оплачено', barMaxWidth: 12, data: win.map(r => r.paid) }),
    ],
  });
  const pers = [...new Set(L.map(l => l.per).filter(Boolean))];
  const order = ['IV кв. 2025', 'I пів. 2026', 'II пів. 2026'];
  pers.sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  const kinds = [...groupBy(L.filter(l => l.price && l.strong !== 'посилений'), l => l.kind)].filter(([, a]) => a.length >= 3).map(([k]) => k);
  const shortKind = k => k.replace('Комплект раціонів (сніданок+обід+вечеря)', 'Комплект С+О+В').replace('ДПНП (добовий набір)', 'ДПНП').replace('Раціон ', '');
  chart('nguP', {
    legend: legend({ data: pers }),
    grid: { left: 8, right: 12, top: 40, bottom: 4, containLabel: true },
    tooltip: { ...TT, trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(255,255,255,.04)' } }, formatter: ps => `<b>${esc(ps[0].name)}</b> (звичайний)<br>` + ps.filter(p => p.value != null).map(p => tipRow(p.color, p.seriesName, nf2.format(p.value) + ' грн')).join('') },
    xAxis: axisCat({ data: kinds.map(shortKind), axisLabel: { color: INK2, interval: 0, fontSize: 11 } }), yAxis: axisVal({ axisLabel: { color: INK3, fontSize: 11, formatter: v => v + ' грн' } }),
    series: pers.map((p, i) => vbar(S[[2, 0, 1][i] ?? i], { name: p, barMaxWidth: 20, data: kinds.map(k => { const m = median(L.filter(l => l.kind === k && l.per === p && l.price && l.strong !== 'посилений').map(l => l.price)); return m == null ? null : +m.toFixed(2); }) })),
  });
  table('nguTable', {
    file: 'ngu-loty', sort: 'end', rows: L, pageSize: 15, rowClass: r => (/ДІДЖИТЕЛ/i.test(r.win || '') ? 'me' : ''),
    cols: [
      { k: 'id', t: 'ID', fmt: idLink },
      { k: 'end', t: 'Кінець подання', fmt: dLabel },
      { k: 'cust', t: 'Замовник', wrap: true },
      { k: 'kind', t: 'Вид пайка', fmt: (v, r) => esc(v) + (r.strong === 'посилений' ? ' <span class="badge warn">посилений</span>' : '') },
      { k: 'qty', t: 'Наборів', num: true, fmt: int },
      { k: 'exp', t: 'Очікувана', num: true, fmt: v => money(v, '') },
      { k: 'offers', t: 'Пропоз.', num: true, fmt: int },
      { k: 'win', t: 'Переможець', fmt: v => (v ? `<b>${esc(v)}</b>` : '—') },
      { k: 'price', t: 'Ціна набору', num: true, fmt: v => (v ? nf2.format(v) : '—') },
      { k: 'sum', t: 'Договір', num: true, fmt: v => money(v, '') },
      { k: 'paid', t: 'Оплачено', num: true, fmt: v => money(v, '') },
      { k: 'till', t: 'Поставка до', fmt: dLabel },
      { k: 'st', t: 'Статус', fmt: v => `<span class="badge ${/не відбув|скасов/i.test(v || '') ? 'bad' : /договір/i.test(v || '') ? 'good' : 'info'}">${esc(v)}</span>` },
    ],
  });
}

/* ---------------- AOZ */
function renderAOZ() {
  const L = D.aoz.lots, B = D.aoz.bids;
  const pd = sum(L, l => l.pd), sumC = sum(L, l => l.sum), exp = sum(L, l => l.exp);
  $('aozKpis').innerHTML = [
    kpi('Сума договорів', moneyHtml(sumC), `${int(L.length)} лотів · очікувана ${money(exp)}`, 'hero'),
    kpi('Людино-діб', int(pd), 'комплектів продуктів на 2027 рік'),
    kpi('Середня ціна комплекту', moneyHtml(sumC / (pd || 1)), 'за людино-добу, з ПДВ', '', 'rgba(0,168,136,.18)'),
    kpi('Економія', pct(1 - sumC / (exp || 1)), `${money(exp - sumC)} від очікуваної`, '', 'rgba(10,172,35,.2)'),
    kpi('Учасників', int(new Set(B.map(b => b.who)).size), `${nf1.format(B.length / (L.length || 1))} пропозицій на лот`, '', 'rgba(152,135,239,.2)'),
  ].join('');
  const lotKey = l => `${l.id.slice(-8)}·${l.lot}`;
  const lots = L.slice().sort((a, b) => (b.price || 0) - (a.price || 0));
  const ylab = lots.map(l => `Лот ${l.lot} · ${short(l.region, 22)}`);
  const idx = new Map(lots.map((l, i) => [lotKey(l), i]));
  const pts = B.filter(b => b.price && idx.has(`${b.id.slice(-8)}·${b.lot}`)).map(b => ({ value: [b.price, idx.get(`${b.id.slice(-8)}·${b.lot}`)], b }));
  chart('aozDots', {
    legend: legend({ data: ['Пропозиція', 'Переможець'] }),
    grid: { left: 8, right: 24, top: 36, bottom: 24, containLabel: true },
    xAxis: axisVal({ scale: true, name: 'грн за комплект', nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: INK3 }, axisLabel: { color: INK3, fontSize: 11, formatter: v => nf0.format(v) } }),
    yAxis: axisCat({ data: ylab, axisLine: { show: false }, splitLine: { show: true, lineStyle: { color: GRID } } }),
    tooltip: { ...TT, trigger: 'item', formatter: p => { const b = p.data.b; return `<b>${esc(b.who)}</b><br>${ylab[p.value[1]]}<br>Ціна комплекту: <b>${nf2.format(b.price)} грн</b><br>Пропозиція: ${money(b.bid)}<br>Місце: ${int(b.place)}${b.win ? ' · <b style="color:#53c556">переможець</b>' : ''}`; } },
    series: [
      { name: 'Пропозиція', type: 'scatter', symbolSize: 10, data: pts.filter(p => !p.b.win), itemStyle: { color: S[0], opacity: .8, borderColor: SURF, borderWidth: 2 } },
      { name: 'Переможець', type: 'scatter', symbol: 'path://M12 2l2.9 6.3 6.9.6-5.2 4.6 1.6 6.8L12 16.8 5.8 20.3l1.6-6.8L2.2 8.9l6.9-.6z', symbolSize: 18, data: pts.filter(p => p.b.win), itemStyle: { color: DIG, borderColor: SURF, borderWidth: 1 }, z: 5 },
    ],
  });
  const w = [...groupBy(L, l => l.win)].map(([k, a]) => ({ name: k, v: sum(a, l => l.sum), tip: `${a.length} лотів · ${int(sum(a, l => l.pd))} людино-діб` })).sort((a, b) => b.v - a.v);
  rankChart('aozW', w, { labelW: 220, fmt: v => money(v) + ' · ' + pct(v / sumC, 0) });
  const regs = [...groupBy(L, l => l.region)].map(([k, a]) => ({ k, zsu: sum(a, l => l.zsu), dsst: sum(a, l => l.dsst) })).sort((a, b) => (a.zsu + a.dsst) - (b.zsu + b.dsst));
  chart('aozReg', {
    legend: legend({ data: ['ЗСУ', 'ДССТ'] }),
    grid: { left: 8, right: 20, top: 36, bottom: 4, containLabel: true },
    tooltip: { ...TT, trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(255,255,255,.04)' } }, formatter: ps => `<b>${esc(ps[0].name)}</b><br>` + ps.map(p => tipRow(p.color, p.seriesName, int(p.value) + ' л/д')).join('') },
    xAxis: axisVal({ axisLabel: { color: INK3, fontSize: 11, formatter: v => moneyShort(v) } }),
    yAxis: axisCat({ data: regs.map(r => r.k), axisLine: { show: false }, axisLabel: { color: INK2, width: 170, overflow: 'truncate' } }),
    series: [
      { name: 'ЗСУ', type: 'bar', stack: 'a', barMaxWidth: 16, data: regs.map(r => r.zsu), itemStyle: { color: S[0], borderColor: SURF, borderWidth: 1 } },
      { name: 'ДССТ', type: 'bar', stack: 'a', barMaxWidth: 16, data: regs.map(r => r.dsst), itemStyle: { color: S[3], borderColor: SURF, borderWidth: 1, borderRadius: [0, 4, 4, 0] } },
    ],
  });
  table('aozTable', {
    file: 'aoz-katalog-2027', sort: 'sum', rows: L, pageSize: 25,
    cols: [
      { k: 'id', t: 'ID', fmt: idLink },
      { k: 'lot', t: 'Лот', num: true, fmt: int },
      { k: 'region', t: 'Базова область' },
      { k: 'pd', t: 'Людино-діб', num: true, fmt: int },
      { k: 'exp', t: 'Очікувана', num: true, fmt: v => money(v, '') },
      { k: 'offers', t: 'Учасн.', num: true, fmt: int },
      { k: 'win', t: 'Переможець', fmt: v => `<b>${esc(v)}</b>` },
      { k: 'sum', t: 'Договір', num: true, bar: S[0], fmt: v => money(v, '') },
      { k: 'price', t: 'Ціна компл.', num: true, fmt: v => nf2.format(v) },
      { k: 'disc', t: 'Знижка', num: true, fmt: v => pct(v) },
    ],
  });
}

/* ---------------- boot */
function boot() {
  initFilters();
  $('nav').onclick = e => { const b = e.target.closest('button[data-view]'); if (b) show(b.dataset.view); };
  $('menuBtn').onclick = () => $('side').classList.toggle('open');
  $('drawerBg').onclick = closeDrawer; $('drawerX').onclick = closeDrawer;
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });
  $('foot').innerHTML = `Дані: Prozorro та внутрішні звіти<br>Оновлено: ${esc(D.generated)}<br>Суми з ПДВ (без ПДВ → ×1,2)`;
  const v = location.hash.slice(1);
  show(VIEWS[v] ? v : 'overview');
}
boot();
})();
