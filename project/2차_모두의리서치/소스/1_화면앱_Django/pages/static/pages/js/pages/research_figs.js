/* 근거 리서치 · 그림으로 보기 (v0.39.12, PM 2026-11-16)
   답 화면의 숫자를 그림으로 보여 준다. 엔진이 답과 함께 넘긴 자료(실행 기록의 묶음)를 그대로 그릴 뿐,
   새로 판단하지 않는다(싸다·비싸다·매수 구간 같은 표시 없음). 그림마다 「근거 ›」로 같은 답의 숫자 근거를 연다.
   T1 주가: 종가·이동평균·거래량 / 기간별 수익률 / 1년 범위 안 위치
   T2 실적·수급: 연도별 매출·영업이익 / 사업부별 분기 매출 / 투자자별 누적 순매수
   T3 증권사 전망: 날짜별 전망 범위·중앙값 (forecastView 안에서 RFig.forecast 로 그림)
   research.js 의 viewAnswer 가 RFig.render(a, id, 상자) 를 부른다. 이 파일이 없거나 실패해도 답 화면은 그대로다. */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const W = 720;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
  const C = { up: '#D42F40', down: '#2F6BEA', ink: '#12152B', muted: '#62678A', grid: '#E4E6F0', brand: '#B0306E',
    ma20: '#E08A00', ma60: '#2E9C6A', ma120: '#7A5AC8', vol: '#C9CCDD', foreign: '#2F6BEA', inst: '#E08A00', indiv: '#9AA0B8',
    series: ['#B0306E', '#2F6BEA', '#2E9C6A', '#E08A00', '#7A5AC8', '#8F93B3', '#D42F40'] };

  /* ---------- 숫자 모양 ---------- */
  const won = (v) => `${Math.round(v).toLocaleString('ko-KR')}원`;
  const joFromMn = (mn) => `${(mn / 1e6).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}조`;
  const shares = (v) => {
    const a = Math.abs(v), s = v < 0 ? '−' : v > 0 ? '+' : '';
    if (a >= 1e8) return `${s}${(a / 1e8).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}억 주`;
    if (a >= 1e4) return `${s}${Math.round(a / 1e4).toLocaleString('ko-KR')}만 주`;
    return `${s}${Math.round(a).toLocaleString('ko-KR')}주`;
  };
  const pct = (v) => `${v > 0 ? '+' : ''}${v.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}%`;
  const md = (d) => { const [, m, dd] = String(d).slice(0, 10).split('-'); return `${+m}/${+dd}`; };
  const ymd = (d) => String(d).slice(0, 10);

  /* ---------- 눈금: 보기 좋은 간격 ---------- */
  function ticks(lo, hi, n = 4) {
    if (!(hi > lo)) { const p = Math.abs(lo) || 1; lo -= p * 0.1; hi += p * 0.1; }
    const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) || raw;
    const a = Math.floor(lo / step + 1e-9) * step, b = Math.ceil(hi / step - 1e-9) * step, out = [];
    for (let k = 0, v = a; v <= b + step * 1e-6 && k < 50; k++, v = a + k * step) out.push(+v.toFixed(10));
    if (out.length < 2) out.push(+(a + step).toFixed(10));
    return out;
  }

  /* ---------- 그림 틀: 제목 · 근거 · 설명 · 그림 · 범례 ---------- */
  function frame({ title, sub, ev, note, legend }) {
    const box = document.createElement('figure');
    box.className = 'rfig';
    box.innerHTML = `<figcaption class="rfig-h"><div><b>${esc(title)}</b>${sub ? `<span class="rfig-sub">${esc(sub)}</span>` : ''}</div>
      ${ev != null ? `<button class="rs-ev" type="button" data-ev="${esc(ev)}">근거 ›</button>` : ''}</figcaption>
      ${legend ? `<div class="rfig-leg">${legend.map((l) => `<span><i style="background:${l.color}${l.dash ? ';background:repeating-linear-gradient(90deg,' + l.color + ' 0 4px,transparent 4px 7px)' : ''}"></i>${esc(l.name)}</span>`).join('')}</div>` : ''}
      <div class="rfig-plot"></div>
      ${note ? `<p class="rfig-note">${note}</p>` : ''}`;
    return box;
  }
  const svgEl = (tag, attrs = {}, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  };

  /* ---------- 시간 선 그림 (가격·누적 순매수·사업부 매출·전망 공통) ----------
     opt: dates[], lines[{name,color,values,width,dash}], band{lo[],hi[],color}, bars{values,color,label,fmt} (아래 작은 칸),
          yfmt, height, zero(0 선), dots(점 표시), tipExtra(i) */
  function timeChart(plot, opt) {
    const n = opt.dates.length;
    const H = opt.height || 260, VB = opt.bars ? 70 : 0, L = 70, R = 14, T = 12, B = 26;
    const PH = H - T - B - (VB ? VB + 10 : 0);
    const vals = opt.lines.flatMap((l) => l.values).concat(opt.band ? opt.band.lo.concat(opt.band.hi) : []).filter((v) => v != null);
    if (opt.zero) vals.push(0);
    if (opt.hline && opt.hline.v != null) vals.push(opt.hline.v);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const tk = ticks(lo, hi, opt.ticks || 4); lo = tk[0]; hi = tk[tk.length - 1];
    const X = (i) => L + (n === 1 ? (W - L - R) / 2 : (i / (n - 1)) * (W - L - R));
    const Y = (v) => T + PH - ((v - lo) / (hi - lo || 1)) * PH;
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'rfig-svg', role: 'img', 'aria-label': opt.aria || '' });
    for (const v of tk) {
      svgEl('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: v === 0 && opt.zero ? '#9AA0B8' : C.grid, 'stroke-dasharray': v === 0 && opt.zero ? '4 3' : null }, svg);
      const t = svgEl('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end', class: 'rfig-ax' }, svg); t.textContent = opt.yfmt(v);
    }
    // 날짜 눈금: 처음 · 가운데 몇 개 · 끝
    const xi = n <= 6 ? [...Array(n).keys()] : [0, Math.round((n - 1) / 3), Math.round((2 * (n - 1)) / 3), n - 1];
    for (const i of xi) {
      const t = svgEl('text', { x: X(i), y: H - 8, 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle', class: 'rfig-ax' }, svg);
      t.textContent = opt.xfmt ? opt.xfmt(opt.dates[i]) : md(opt.dates[i]);
    }
    if (opt.band) {
      const pts = [], back = [];
      opt.band.lo.forEach((v, i) => { if (v != null && opt.band.hi[i] != null) { pts.push(`${X(i)},${Y(opt.band.hi[i])}`); back.unshift(`${X(i)},${Y(v)}`); } });
      if (pts.length) svgEl('polygon', { points: pts.concat(back).join(' '), fill: opt.band.color, opacity: 0.18 }, svg);
    }
    for (const l of opt.lines) {
      let d = '', pen = false;
      l.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; });
      if (d) svgEl('path', { d, fill: 'none', stroke: l.color, 'stroke-width': l.width || 2, 'stroke-dasharray': l.dash || null, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
      if (opt.dots || l.dots) l.values.forEach((v, i) => { if (v != null) svgEl('circle', { cx: X(i), cy: Y(v), r: 3.5, fill: l.hollow && l.hollow[i] ? '#fff' : l.color, stroke: l.color, 'stroke-width': 1.5 }, svg); });
    }
    if (opt.marks) for (const m of opt.marks) {   // 표시 점(최고·최저 등)
      svgEl('circle', { cx: X(m.i), cy: Y(m.v), r: 4, fill: '#fff', stroke: m.color, 'stroke-width': 2 }, svg);
      const t = svgEl('text', { x: Math.min(Math.max(X(m.i), L + 30), W - R - 30), y: Y(m.v) + (m.below ? 18 : -9), 'text-anchor': 'middle', class: 'rfig-mark', fill: m.color }, svg);
      t.textContent = m.text;
    }
    if (opt.hline) {   // 가로 기준선 (예: 실제값)
      const h = opt.hline;
      svgEl('line', { x1: L, x2: W - R, y1: Y(h.v), y2: Y(h.v), stroke: h.color, 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }, svg);
      const t = svgEl('text', { x: W - R, y: Y(h.v) - 6, 'text-anchor': 'end', class: 'rfig-mark', fill: h.color }, svg); t.textContent = h.text;
    }
    if (opt.bars) {   // 아래 작은 칸: 거래량
      const top = T + PH + 10 + 8, bh = VB - 8;
      const bmax = Math.max(...opt.bars.values.filter((v) => v != null), 1);
      const bw = Math.max(1, ((W - L - R) / n) * 0.7);
      opt.bars.values.forEach((v, i) => { if (v == null) return; const h = (v / bmax) * bh; svgEl('rect', { x: X(i) - bw / 2, y: top + bh - h, width: bw, height: h, fill: opt.bars.colors ? opt.bars.colors[i] : opt.bars.color }, svg); });
      const t = svgEl('text', { x: L - 8, y: top + 10, 'text-anchor': 'end', class: 'rfig-ax' }, svg); t.textContent = opt.bars.label;
    }
    // 마우스·손가락·방향키: 가장 가까운 날짜의 값
    const cur = svgEl('line', { y1: T, y2: T + PH, stroke: '#12152B', 'stroke-width': 1, opacity: 0.35, visibility: 'hidden' }, svg);
    const tip = document.createElement('div'); tip.className = 'rfig-tip'; tip.hidden = true;
    plot.style.position = 'relative'; plot.appendChild(svg); plot.appendChild(tip);
    let at = -1;
    const show = (i) => {
      i = Math.max(0, Math.min(n - 1, i)); at = i;
      cur.setAttribute('x1', X(i)); cur.setAttribute('x2', X(i)); cur.setAttribute('visibility', 'visible');
      const rowsH = opt.lines.filter((l) => l.values[i] != null).map((l) => `<span><i style="background:${l.color}"></i>${esc(l.name)} <b>${esc(opt.tipfmt ? opt.tipfmt(l.values[i], l) : opt.yfmt(l.values[i]))}</b></span>`);
      if (opt.bars && opt.bars.values[i] != null) rowsH.push(`<span><i style="background:${C.vol}"></i>${esc(opt.bars.name || opt.bars.label)} <b>${esc(opt.bars.fmt(opt.bars.values[i]))}</b></span>`);
      if (opt.tipExtra) rowsH.push(opt.tipExtra(i));
      tip.innerHTML = `<div class="rfig-tip-d">${esc(opt.tipDate ? opt.tipDate(opt.dates[i]) : ymd(opt.dates[i]))}</div>${rowsH.join('')}`;
      tip.hidden = false;
      const r = svg.getBoundingClientRect(), px = (X(i) / W) * r.width;
      const tw = tip.offsetWidth;
      tip.style.left = `${px + 12 + tw > r.width ? Math.max(0, px - 12 - tw) : px + 12}px`;
      tip.style.top = '8px';
    };
    const hide = () => { at = -1; cur.setAttribute('visibility', 'hidden'); tip.hidden = true; };
    const idx = (cx) => { const r = svg.getBoundingClientRect(); const x = ((cx - r.left) / r.width) * W; return Math.round(((x - L) / (W - L - R)) * (n - 1)); };
    svg.setAttribute('tabindex', '0');
    svg.addEventListener('pointermove', (e) => show(idx(e.clientX)));
    svg.addEventListener('pointerdown', (e) => show(idx(e.clientX)));
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    svg.addEventListener('focus', () => { if (at < 0) show(n - 1); });
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', (e) => {
      const k = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: n - 1 };
      if (e.key in k) { e.preventDefault(); show(k[e.key]); } else if (e.key === 'Escape') hide();
    });
    return svg;
  }

  /* ---------- 가로 막대 (수익률 등, 0 기준 좌우) ---------- */
  function hbars(plot, items, fmt, aria) {
    const rowH = 34, L = 92, R = 70, H = items.length * rowH + 16;
    const vals = items.map((it) => it.v);
    const m = Math.max(...vals.map(Math.abs), 1);
    const z = L + (W - L - R) * (Math.min(...vals) < 0 ? (Math.max(...vals) > 0 ? m / (2 * m) : 1) : 0);
    const S = (W - L - R) * (Math.min(...vals) < 0 && Math.max(...vals) > 0 ? 0.5 : 1) / m;
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'rfig-svg', role: 'img', 'aria-label': aria });
    svgEl('line', { x1: z, x2: z, y1: 4, y2: H - 4, stroke: '#9AA0B8' }, svg);
    items.forEach((it, i) => {
      const y = 8 + i * rowH, w = Math.abs(it.v) * S, col = it.v > 0 ? C.up : it.v < 0 ? C.down : C.muted;
      const g = svgEl('g', { 'data-ev': it.ev ?? null, class: it.ev != null ? 'rfig-hit' : null }, svg);
      const lb = svgEl('text', { x: L - 10, y: y + rowH / 2, 'text-anchor': 'end', class: 'rfig-lab' }, g); lb.textContent = it.name;
      svgEl('rect', { x: it.v >= 0 ? z : z - w, y: y + 5, width: Math.max(w, 1.5), height: rowH - 14, rx: 4, fill: col }, g);
      const vt = svgEl('text', { x: it.v >= 0 ? z + w + 6 : z - w - 6, y: y + rowH / 2, 'text-anchor': it.v >= 0 ? 'start' : 'end', class: 'rfig-val', fill: col }, g);
      vt.textContent = fmt(it.v);
    });
    plot.appendChild(svg);
  }

  /* ---------- 묶은 세로 막대 (연도별 매출·영업이익) ---------- */
  function groupBars(plot, groups, seriesDef, fmt, aria) {
    const H = 240, L = 70, R = 14, T = 22, B = 30;
    const vals = groups.flatMap((g) => seriesDef.map((s) => g.v[s.key])).filter((v) => v != null);
    const tk = ticks(Math.min(0, ...vals), Math.max(0, ...vals)); const lo = tk[0], hi = tk[tk.length - 1];
    const Y = (v) => T + (H - T - B) - ((v - lo) / (hi - lo || 1)) * (H - T - B);
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'rfig-svg', role: 'img', 'aria-label': aria });
    for (const v of tk) {
      svgEl('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: v === 0 ? '#9AA0B8' : C.grid }, svg);
      const t = svgEl('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end', class: 'rfig-ax' }, svg); t.textContent = fmt(v);
    }
    const gw = (W - L - R) / groups.length, bw = Math.min(56, (gw * 0.7) / seriesDef.length);
    groups.forEach((g, gi) => {
      const cx = L + gw * gi + gw / 2;
      seriesDef.forEach((s, si) => {
        const v = g.v[s.key]; if (v == null) return;
        const x = cx - (bw * seriesDef.length) / 2 + si * bw;
        const gg = svgEl('g', { 'data-ev': g.ev?.[s.key] ?? null, class: g.ev?.[s.key] != null ? 'rfig-hit' : null }, svg);
        svgEl('rect', { x: x + 2, y: Math.min(Y(v), Y(0)), width: bw - 4, height: Math.max(Math.abs(Y(v) - Y(0)), 1), rx: 4, fill: s.color }, gg);
        const t = svgEl('text', { x: x + bw / 2, y: (v >= 0 ? Y(v) - 6 : Y(v) + 14), 'text-anchor': 'middle', class: 'rfig-val', fill: C.ink }, gg); t.textContent = fmt(v);
      });
      const t = svgEl('text', { x: cx, y: H - 8, 'text-anchor': 'middle', class: 'rfig-lab' }, svg); t.textContent = g.label;
    });
    plot.appendChild(svg);
  }

  /* ---------- 범위 안 위치 (1년 최저 ~ 최고) ---------- */
  function rangeBar(plot, r, aria) {
    const H = 92, L = 30, R = 30, y = 40;
    const X = (v) => L + ((v - r.lo) / (r.hi - r.lo || 1)) * (W - L - R);
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'rfig-svg', role: 'img', 'aria-label': aria });
    svgEl('rect', { x: L, y: y - 6, width: W - L - R, height: 12, rx: 6, fill: '#EFF0F6' }, svg);
    svgEl('rect', { x: L, y: y - 6, width: Math.max(X(r.cur) - L, 2), height: 12, rx: 6, fill: C.brand, opacity: 0.35 }, svg);
    for (const m of r.refs || []) {
      svgEl('line', { x1: X(m.v), x2: X(m.v), y1: y - 11, y2: y + 11, stroke: m.color, 'stroke-width': 2 }, svg);
    }
    svgEl('circle', { cx: X(r.cur), cy: y, r: 8, fill: C.brand, stroke: '#fff', 'stroke-width': 3 }, svg);
    const ct = svgEl('text', { x: Math.min(Math.max(X(r.cur), L + 60), W - R - 60), y: y - 16, 'text-anchor': 'middle', class: 'rfig-val', fill: C.brand }, svg); ct.textContent = r.curText;
    const a = svgEl('text', { x: L, y: y + 30, class: 'rfig-lab' }, svg); a.textContent = r.loText;
    const b = svgEl('text', { x: W - R, y: y + 30, 'text-anchor': 'end', class: 'rfig-lab' }, svg); b.textContent = r.hiText;
    plot.appendChild(svg);
  }

  /* ---------- 자료 받기: 실행 기록 → 단계별 묶음 ---------- */
  async function packets(id) {
    const run = await fetch(`/api/runs/${encodeURIComponent(id)}`, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null));
    const out = {};
    if (!run || !Array.isArray(run.nodes)) return out;
    const want = new Set(['T06', 'T07', 'N01', 'N19']);
    await Promise.all(run.nodes.filter((n) => want.has(n.node_type) && n.output_packet && n.status !== 'failed').map(async (n) => {
      const p = await fetch(`/api/packets/${encodeURIComponent(n.output_packet)}`, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (p && p.payload) out[n.node_type] = p.payload;
    }));
    return out;
  }
  // 같은 답의 숫자 줄(근거 서랍과 같은 번호): 'i' + 순번
  const evOf = (a, test) => { const i = (a.items || []).findIndex(test); return i < 0 ? null : `i${i}`; };
  const itemVal = (a, label) => { const it = (a.items || []).find((x) => x.label === label); return it ? num(it.value) : null; };

  /* ---------- T1 주가 ---------- */
  function sma(c, w) { const o = Array(c.length).fill(null); let s = 0; for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= w) s -= c[i - w]; if (i >= w - 1) o[i] = s / w; } return o; }
  function priceFigs(box, a, t06) {
    const rows = (t06.rows || []).filter((r) => num(r.close) != null).sort((x, y) => ymd(x.trade_date).localeCompare(ymd(y.trade_date)));
    if (rows.length < 20) return 0;
    const close = rows.map((r) => num(r.close)), vol = rows.map((r) => num(r.volume));
    const m20 = sma(close, 20), m60 = sma(close, 60), m120 = sma(close, 120);
    const k = Math.max(0, rows.length - 252);   // 그림은 최근 1년(252거래일)
    const dates = rows.slice(k).map((r) => r.trade_date), cl = close.slice(k);
    let hiI = 0, loI = 0; cl.forEach((v, i) => { if (v > cl[hiI]) hiI = i; if (v < cl[loI]) loI = i; });
    const ups = cl.map((v, i) => (i === 0 ? C.vol : v >= (cl[i - 1] ?? v) ? '#F0B3BA' : '#B7CBF6'));
    let n = 0;
    // ① 종가 · 이동평균 · 거래량
    const f1 = frame({ title: '주가 흐름 · 이동평균 · 거래량', sub: `최근 ${cl.length}거래일 종가 (수정주가 아님)`,
      ev: evOf(a, (x) => x.label === '20일 이동평균') ?? evOf(a, (x) => x.label === '기준 종가'),
      legend: [{ name: '종가', color: C.ink }, { name: '20일 평균', color: C.ma20 }, { name: '60일 평균', color: C.ma60 }, { name: '120일 평균', color: C.ma120 }],
      note: '이동평균은 같은 종가로 다시 계산해 그렸습니다(답의 숫자와 같은 식). 선의 위·아래는 사실일 뿐 매수·매도 신호가 아닙니다.' });
    box.appendChild(f1);
    timeChart(f1.querySelector('.rfig-plot'), {
      dates, height: 330, ticks: 6, yfmt: (v) => (v >= 1e4 ? `${(v / 1e4).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}만` : v.toLocaleString('ko-KR')), tipfmt: (v) => won(v),
      lines: [{ name: '120일 평균', color: C.ma120, values: m120.slice(k), width: 1.5 }, { name: '60일 평균', color: C.ma60, values: m60.slice(k), width: 1.5 },
        { name: '20일 평균', color: C.ma20, values: m20.slice(k), width: 1.5 }, { name: '종가', color: C.ink, values: cl, width: 2.2 }],
      marks: [{ i: hiI, v: cl[hiI], color: C.up, text: `최고 ${won(cl[hiI])}` }, { i: loI, v: cl[loI], color: C.down, text: `최저 ${won(cl[loI])}`, below: true }],
      bars: { values: vol.slice(k), colors: ups, label: '거래량', name: '거래량', fmt: (v) => `${Math.round(v).toLocaleString('ko-KR')}주` },
      aria: `${a.name || ''} 최근 ${cl.length}거래일 종가와 20·60·120일 이동평균, 거래량. 마지막 종가 ${won(cl[cl.length - 1])}`,
    }); n++;
    // ② 기간별 수익률
    const R = [['1주', '1주 수익률'], ['1개월', '1개월 수익률'], ['3개월', '3개월 수익률'], ['6개월', '6개월 수익률'], ['1년', '1년 수익률']]
      .map(([nm, lab]) => ({ name: nm, v: itemVal(a, lab), ev: evOf(a, (x) => x.label === lab) })).filter((x) => x.v != null);
    if (R.length >= 2) {
      const f2 = frame({ title: '기간별 수익률', sub: '기준 종가 대비 · 막대를 누르면 근거', ev: R[0].ev,
        note: '빨강 = 올랐음, 파랑 = 내렸음(한국 관례). 지난 기록이며 앞으로의 방향이 아닙니다.' });
      box.appendChild(f2);
      hbars(f2.querySelector('.rfig-plot'), R, pct, `기간별 수익률: ${R.map((x) => `${x.name} ${pct(x.v)}`).join(', ')}`); n++;
    }
    // ③ 1년 범위 안 위치
    const lo = cl[loI], hi = cl[hiI], now = cl[cl.length - 1];
    if (hi > lo) {
      const pos = ((now - lo) / (hi - lo)) * 100;
      const f3 = frame({ title: '1년 가격 범위 안의 위치', sub: `최근 ${cl.length}거래일 종가 기준 · 아래에서 ${pos.toFixed(0)}% 지점`,
        ev: evOf(a, (x) => String(x.label).startsWith('252거래일 최고')),
        legend: [{ name: '20일 평균', color: C.ma20 }, { name: '60일 평균', color: C.ma60 }, { name: '120일 평균', color: C.ma120 }],
        note: `위치(%) = (현재 − 최저) ÷ (최고 − 최저). 계산한 값이며 「싸다·비싸다」가 아닙니다.` });
      box.appendChild(f3);
      const refs = [[m20, C.ma20], [m60, C.ma60], [m120, C.ma120]].map(([m, c]) => ({ v: m[m.length - 1], color: c })).filter((r) => r.v != null && r.v >= lo && r.v <= hi);
      rangeBar(f3.querySelector('.rfig-plot'), { lo, hi, cur: now, refs, curText: `현재 ${won(now)}`,
        loText: `최저 ${won(lo)} (${ymd(dates[loI])})`, hiText: `최고 ${won(hi)} (${ymd(dates[hiI])})` },
      `1년 범위 최저 ${won(lo)}에서 최고 ${won(hi)} 사이, 현재 ${won(now)}는 아래에서 ${pos.toFixed(0)}% 지점`); n++;
    }
    return n;
  }

  /* ---------- T2 수급 ---------- */
  function flowFig(box, a, t07) {
    const rows = (t07.rows || []).slice().sort((x, y) => ymd(x.trade_date).localeCompare(ymd(y.trade_date))).slice(-120);
    if (rows.length < 10) return 0;
    const cum = (k) => { let s = 0; return rows.map((r) => { const v = num(r[k]); if (v == null) return null; s += v; return s; }); };
    const f = frame({ title: '투자자별 누적 순매수', sub: `최근 ${rows.length}거래일 · 첫날부터 더한 주식 수`,
      ev: evOf(a, (x) => x.label === '60거래일 누적 순매수') ?? evOf(a, (x) => x.node_type === 'N07'),
      legend: [{ name: '외국인', color: C.foreign }, { name: '기관', color: C.inst }, { name: '개인', color: C.indiv }],
      note: '선이 올라가면 그 기간 산 주식이 판 주식보다 많았다는 뜻입니다. 포털(네이버) 수집값이며 거래소 공식 자료와 아직 대조하지 않았습니다.' });
    box.appendChild(f);
    timeChart(f.querySelector('.rfig-plot'), {
      dates: rows.map((r) => r.trade_date), zero: true, height: 270, yfmt: shares,
      lines: [{ name: '개인', color: C.indiv, values: cum('individual_net_qty') }, { name: '기관', color: C.inst, values: cum('institution_net_qty') }, { name: '외국인', color: C.foreign, values: cum('foreign_net_qty'), width: 2.4 }],
      aria: `${a.name || ''} 최근 ${rows.length}거래일 외국인·기관·개인 누적 순매수`,
    });
    return 1;
  }

  /* ---------- T2 실적 ---------- */
  function earningsFig(box, a, n01) {
    const facts = (n01.facts || []).filter((f) => ['revenue', 'operatingProfit'].includes(f.metric) && num(f.value) != null);
    const years = [...new Set(facts.map((f) => f.period))].sort();
    if (!years.length) return 0;
    const unit = facts[0].unit || '';
    const toJo = unit.replace(/\s/g, '') === '백만원';
    const groups = years.map((y) => {
      const v = {}, ev = {};
      for (const m of ['revenue', 'operatingProfit']) {
        const f = facts.find((x) => x.period === y && x.metric === m); if (!f) continue;
        v[m] = num(f.value); ev[m] = evOf(a, (x) => x.node_type === 'N01' && x.label.endsWith(`${y}년 ${f.metric_label}`));
      }
      const mg = itemVal(a, `${a.name} ${y}년 영업이익률`);
      return { label: `${y}년${mg != null ? ` · 이익률 ${mg}%` : ''}`, v, ev };
    });
    const f = frame({ title: '연도별 매출액 · 영업이익', sub: `DART 사업보고서 ${toJo ? '(조 원)' : `(${unit})`} · 막대를 누르면 근거`,
      ev: groups[groups.length - 1].ev.revenue, legend: [{ name: '매출액', color: '#C9A3B8' }, { name: '영업이익', color: C.brand }] });
    box.appendChild(f);
    groupBars(f.querySelector('.rfig-plot'), groups, [{ key: 'revenue', color: '#C9A3B8' }, { key: 'operatingProfit', color: C.brand }],
      (v) => (toJo ? joFromMn(v) : v.toLocaleString('ko-KR')), `${a.name || ''} 연도별 매출액과 영업이익`);
    return 1;
  }
  function segmentFig(box, a, n19) {
    const t = (n19.tables || [])[0]; if (!t || !t.rows || t.cols.length < 3) return 0;
    const q = t.cols.slice(1);
    const parse = (s) => { const m = String(s ?? '').replace(/,/g, '').match(/^-?\d+(\.\d+)?/); return m ? Number(m[0]) : null; };
    const lines = t.rows.map((r, i) => ({ name: r[0], color: C.series[i % C.series.length], values: r.slice(1).map(parse), dots: true })).filter((l) => l.values.some((v) => v != null));
    if (!lines.length) return 0;
    const unitEok = /억원/.test(t.title || '');
    const fmt = (v) => (v === 0 ? '0' : unitEok ? (Math.abs(v) >= 1e4 ? `${(v / 1e4).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}조` : `${Math.round(v).toLocaleString('ko-KR')}억`) : v.toLocaleString('ko-KR'));
    const f = frame({ title: String(t.title || '사업부별 분기 매출').replace(/\s*\([^()]*\)\s*$/, ''), sub: '분기 단독 매출 · DART 정기보고서 주석',
      ev: evOf(a, (x) => x.node_type === 'N19'), legend: lines.map((l) => ({ name: l.name, color: l.color })),
      note: t.rows.some((r) => r.some((c) => String(c).includes('※'))) ? '※ 표시 분기는 누적 값끼리 뺀 값입니다(연간 − 9개월 등). 점이 없는 분기는 공시되지 않았거나 같은 정의로 계산할 수 없는 분기입니다.' : '' });
    box.appendChild(f);
    timeChart(f.querySelector('.rfig-plot'), { dates: q, xfmt: (d) => String(d).replace('년 ', '.').replace('분기', 'Q'), tipDate: (d) => d, height: 280, yfmt: fmt, lines, aria: `${a.name || ''} 사업부별 분기 매출` });
    return 1;
  }

  /* ---------- 진입점 ---------- */
  async function render(a, id, mount) {
    if (!mount) return;
    let P; try { P = await packets(id); } catch (e) { return; }
    const box = document.createElement('div'); box.className = 'rfig-grid';
    let n = 0;
    try {
      if (P.T06) n += priceFigs(box, a, P.T06);
      if (P.T07) n += flowFig(box, a, P.T07);
      if (P.N01) n += earningsFig(box, a, P.N01);
      if (P.N19) n += segmentFig(box, a, P.N19);
    } catch (e) { console.warn('[그림]', e); }
    if (!n) { mount.remove(); return; }
    mount.innerHTML = `<h3 style="font-size:17px">그림으로 보기 <span class="muted" style="font-size:13px;font-weight:400">답과 같은 자료 · 판단 표시 없음 · 마우스를 올리거나 방향키로 날짜별 값</span></h3>`;
    mount.appendChild(box);
  }

  /* T3 증권사 전망: forecastView 의 그 탭(연도·항목) 하나를 그림으로. before = 그림을 넣을 자리(그 앞) */
  function forecast(before, t, f, a) {
    if (!before || !t || !(t.series || []).length) return;
    const old = before.parentNode.querySelector('.rfig-fc'); if (old) old.remove();
    const S = t.series;
    const mn = String(f.unit || '').replace(/\s/g, '') === '백만원';
    const v = (x) => num(x);
    const fmt = (x) => (mn ? joFromMn(x) : x.toLocaleString('ko-KR'));
    const va = (f.versus_actual || []).find((r) => String(r.fiscal_year ?? '') === String(t.fiscal_year) && (r.metric ?? t.metric) === t.metric && r.actual != null);
    const fig = frame({ title: `${t.fiscal_year}년 ${t.metric_label || t.metric} — 증권사 전망 범위와 중앙값`, sub: '날짜별로 그날까지 나온 증권사 최신 전망 · 컨센서스 아님',
      ev: evOf(a, (x) => String(x.label).startsWith(`${t.fiscal_year}년 ${t.metric_label}`)),
      legend: [{ name: '중앙값', color: C.brand }, { name: '최저~최고 범위', color: '#E7B6CC' }].concat(va ? [{ name: '실제(공시)', color: C.ink, dash: true }] : []),
      note: '빈 점 = 증권사 3곳 미만이라 대표성이 약한 날. 외부 전망을 모은 기록이며 사실이 아닙니다.' });
    fig.classList.add('rfig-fc');
    before.parentNode.insertBefore(fig, before);
    timeChart(fig.querySelector('.rfig-plot'), {
      dates: S.map((s) => s.date), height: 280, yfmt: fmt, tipExtra: (i) => `<span>증권사 <b>${esc(S[i].n)}곳</b>${S[i].thin ? ' (3곳 미만)' : ''} · 범위 ${esc(fmt(v(S[i].min)))} ~ ${esc(fmt(v(S[i].max)))}</span>`,
      band: { lo: S.map((s) => v(s.min)), hi: S.map((s) => v(s.max)), color: C.brand },
      lines: [{ name: '중앙값', color: C.brand, values: S.map((s) => v(s.median)), width: 2.4, dots: true, hollow: S.map((s) => !!s.thin) }],
      hline: va ? { v: num(va.actual), color: C.ink, text: `실제 ${fmt(num(va.actual))}` } : null,
      aria: `${t.fiscal_year}년 ${t.metric_label} 증권사 전망 중앙값 추이`,
    });
  }


  /* ---------- 여러 회사 한꺼번에: 읽기 쉬운 비교표 (v0.39.18, PM 2026-11-16) ----------
     칸마다 [큰 숫자] + [한 줄 요약] + (증권사 전망이면) [범위 막대·변화·상향/하향]. 같은 열 안에서 크기 비교 막대.
     엔진이 준 글자는 바꾸지 않고 칸에 마우스를 올리면(제목 풍선) 그대로 보임. 새 계산 없음(글자에서 숫자를 읽어 그리기만) */
  const KO = (t) => { const m = String(t).replace(/,/g, '').match(/(-?[\d.]+)\s*(조|억)?/); if (!m) return null; const v = +m[1]; return m[2] === '조' ? v * 1e4 : v; };   // 억 단위
  const FC = /증권사 (\d+)곳.*?중앙값 (-?[\d.,]+\s*(?:조|억)[^\s(]*)\s*\(범위 (-?[\d.,]+\s*(?:조|억))\s*~\s*(-?[\d.,]+\s*(?:조|억))[^,]*,\s*(\d{4}-\d{2}-\d{2}) 기준\)\.\s*(\d{4}-\d{2}-\d{2}) 이후 중앙값 (-?[\d.]+)%\s*·\s*상향 (\d+)·하향 (\d+)·유지 (\d+)/;
  function bigOf(it) {
    const v = num(it.value), u = String(it.unit || '').replace(/\s/g, '');
    if (v == null) return null;
    if (u === '백만원') return Math.abs(v) >= 1e6 ? `${(v / 1e6).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}조` : `${Math.round(v / 100).toLocaleString('ko-KR')}억`;
    if (u === '원') return Math.abs(v) >= 1e12 ? `${(v / 1e12).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}조` : Math.abs(v) >= 1e8 ? `${(v / 1e8).toLocaleString('ko-KR', { maximumFractionDigits: 0 })}억` : won(v);
    if (u === '%') return pct(v);
    return `${v.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}${u ? ` ${u}` : ''}`;
  }
  function batchCell(it, colMax) {
    const text = String(it.text || '');
    const f = text.match(FC);
    const tierCls = { fact: 'bt-fact', calc: 'bt-calc', estimate: 'bt-est' }[it.tier] || '';
    if (f) {
      const [, n, med, lo, hi, asof, since, chg, up, down, flat] = f;
      const L = KO(lo), Hh = KO(hi), M = KO(med);
      const pos = (x) => (Hh > L ? ((x - L) / (Hh - L)) * 100 : 50);
      const c = +chg;
      return `<div class="bt-cell" title="${esc(text)}">
        <div class="bt-big">${esc(med.replace(/\s/g, ''))}</div>
        <div class="bt-range" aria-label="범위 ${esc(lo)} ~ ${esc(hi)}"><i style="left:${pos(M).toFixed(1)}%"></i></div>
        <div class="bt-rl"><span>${esc(lo.replace(/\s/g, ''))}</span><span>${esc(hi.replace(/\s/g, ''))}</span></div>
        <div class="bt-chips"><span class="bt-chip">${esc(n)}곳 · ${esc(asof.slice(5))}</span>
          <span class="bt-chip ${c > 0 ? 'bt-up' : c < 0 ? 'bt-down' : ''}" title="${esc(since)} 이후 중앙값 변화">${c > 0 ? '▲' : c < 0 ? '▼' : '–'} ${esc(Math.abs(c))}%</span>
          <span class="bt-chip" title="상향·하향·유지한 증권사 수">↑${esc(up)} ↓${esc(down)} ＝${esc(flat)}</span></div>
        <div class="bt-tier ${tierCls}">${esc(it.tier_label || '')} · 컨센서스 아님</div></div>`;
    }
    const big = bigOf(it), v = num(it.value);
    const bar = big && v != null && colMax > 0 && it.unit !== '%' ? `<div class="bt-cmp"><i style="width:${Math.max(2, (Math.abs(v) / colMax) * 100).toFixed(1)}%"></i></div>` : '';
    const sub = big ? text.replace(/\s*\(.*$/, '').slice(0, 60) : text;
    return `<div class="bt-cell" title="${esc(text)}">
      ${big ? `<div class="bt-big ${it.unit === '%' ? (v > 0 ? 'bt-upc' : v < 0 ? 'bt-downc' : '') : ''}">${esc(big)}</div>${bar}` : ''}
      <div class="bt-sub">${esc(sub)}</div>
      <div class="bt-tier ${tierCls}">${esc(it.tier_label || '')}</div></div>`;
  }
  /* box: 그릴 곳, BT: 실행 결과, cols: 열 이름, h: {label(it,name), cardName, cutText} */
  function batch(box, BT, cols, h) {
    const find = (r, c) => (r.answer?.key || []).find((x) => h.label(x, r.name) === c) || (r.answer?.items || []).find((x) => h.label(x, r.name) === c);   // 핵심 숫자에 없으면 전체 숫자에서
    const colMax = cols.map((c) => Math.max(0, ...BT.results.map((r) => { const it = find(r, c); const v = it && num(it.value); return v == null ? 0 : Math.abs(v); })));
    const head = (c) => {
      const p = c.match(/^(\d{4}년\s+[^(]+?)\s*\((.*)\)$/);   // 「2025년 영업수익(매출액과 정의 다름 · …)」 → 굵게 + 작게
      if (p) return `<b>${esc(p[1])}</b><small>${esc(p[2])}</small>`;
      const m = c.match(/^(\d{4}년)\s+(\S+)\s+(증권사 전망 집계)$/); return m ? `<b>${esc(m[1])} ${esc(m[2])}</b><small>${esc(m[3])}</small>` : `<b>${esc(c)}</b>`;
    };
    const st = (r) => r.error ? ['bt-st-err', '실패'] : r.answer.status === 'succeeded' ? ['bt-st-ok', '완료'] : r.answer.status === 'partial' ? ['bt-st-part', '일부 보류'] : ['', r.answer.status];
    // 자료 없는 칸의 이유: 엔진 「아직 모르는 것」에서 그 열(연도·계정)에 해당하는 문장을 찾아 그대로. 없으면 보류 사유 첫 문장
    const ACC = { '매출액': 'revenue', '영업이익': 'operatingProfit', '영업활동현금흐름': 'cfo', '유형자산 취득': 'ppeAcquisition', '무형자산 취득': 'intangibleAcquisition' };
    const none = (r, c) => {
      const y = (c.match(/(\d{4})년/) || [])[1], acc = Object.entries(ACC).find(([k]) => c.includes(k));
      const u = (r.answer?.unknown || []).find((x) => y && acc && String(x.text).includes(`${y}년 ${acc[1]}:`));
      let why = u ? String(u.text).split(':').slice(1).join(':').trim() : '';
      if (!why) { const hd = (r.answer?.held || [])[0]; why = hd ? String(hd.text || '').split(/[.。]/)[0] : ''; }
      return `<div class="bt-none">자료 없음${why ? `<small>${esc(why.slice(0, 60))}</small>` : ''}</div>`;
    };
    box.innerHTML = `<div class="bt-wrap"><table class="bt-table"><thead><tr><th class="bt-co">회사</th>${cols.map((c) => `<th>${head(c)}</th>`).join('')}<th class="bt-go"></th></tr></thead><tbody>
      ${BT.results.map((r) => { const [cls, lab] = st(r); return `<tr>
        <td class="bt-co"><b>${esc(r.name)}</b><span class="bt-tk">${esc(r.ticker)}</span><span class="bt-st ${cls}" ${r.error ? `title="${esc(r.error)}"` : ''}>${esc(lab)}</span></td>
        ${cols.map((c, i) => { const it = !r.error && find(r, c); return `<td>${it ? batchCell(it, colMax[i]) : none(r, c)}</td>`; }).join('')}
        <td class="bt-go">${r.run_id ? `<a class="btn" href="#/answer/${esc(r.run_id)}">답 카드 ›</a>` : ''}</td></tr>`; }).join('')}</tbody></table></div>
      <p class="muted" style="font-size:13px">질문: ${esc(h.cardName)} · 기준 ${esc(h.cutText)} · 칸 = 각 회사 답 카드의 「핵심 숫자」 · 칸에 마우스를 올리면 엔진이 준 글자 그대로 · 막대는 같은 열 안 크기 비교 · AI 모델 호출 0회</p>`;
  }

  /* ---------- 컨센서스(연구용) 화면 그림 (v0.39.22, PM 2026-11-16) ----------
     ① 한눈에: 항목마다(매출액 → 영업이익) 연도별 줄 — 연한 막대 = 최저~최고, 작은 점 = 증권사 한 곳, 큰 점 = 중앙값
     ② 흐름: 고른 연도의 매출액·영업이익 전망이 날짜별로 어떻게 바뀌었나(범위 띠 + 중앙값 선, 「증권사 전망」 그림과 같은 모양)
     엔진 /api/consensus 의 broker[].points · series 를 그대로 그림. 새 판단 없음. */
  const MET_ORDER = ['revenue', 'operatingProfit', 'netIncome'];
  const OUT_C = '#E8590C';   // v0.40 튀는 값 표시 색
  function strip(plot, rows, aria) {
    const SW = 1100, RH = 66, L = 70, R = 28, T = 30, B = 26, H = T + rows.length * RH + B;
    const vals = rows.flatMap((r) => [r.lo, r.hi].concat(r.pts.map((p) => p.v))).filter((v) => v != null);
    const tk = ticks(Math.min(...vals), Math.max(...vals), 5), lo = tk[0], hi = tk[tk.length - 1];
    const X = (v) => L + ((v - lo) / (hi - lo || 1)) * (SW - L - R);
    const svg = svgEl('svg', { viewBox: `0 0 ${SW} ${H}`, class: 'rfig-svg', role: 'img', 'aria-label': aria });
    for (const v of tk) {
      svgEl('line', { x1: X(v), x2: X(v), y1: T - 6, y2: H - B, stroke: C.grid }, svg);
      const t = svgEl('text', { x: X(v), y: H - 8, 'text-anchor': 'middle', class: 'rfig-ax' }, svg); t.textContent = joFromMn(v);
    }
    const dots = [];
    rows.forEach((r, i) => {
      const y = T + i * RH + 22;
      const yl = svgEl('text', { x: 6, y: y + 5, class: 'rfig-lab', 'font-weight': 700 }, svg); yl.textContent = r.label;
      const band = svgEl('rect', { x: X(r.lo), y: y - 7, width: Math.max(X(r.hi) - X(r.lo), 3), height: 14, rx: 7, fill: '#E7B6CC', opacity: 0.55 }, svg);
      void band;
      dots[i] = r.pts.map((p) => ({ p, c: svgEl('circle', { cx: X(p.v), cy: y, r: 4.5, fill: C.brand, opacity: 0.45, stroke: p.out ? OUT_C : '#fff', 'stroke-width': p.out ? 2.5 : 1 }, svg) }));   // v0.40 튀는 값 = 주황 테두리
      svgEl('circle', { cx: X(r.med), cy: y, r: 8, fill: C.brand, stroke: '#fff', 'stroke-width': 3, 'pointer-events': 'none' }, svg);
      const mx = Math.min(Math.max(X(r.med), L + 50), SW - R - 50);
      const mt = svgEl('text', { x: mx, y: y - 14, 'text-anchor': 'middle', class: 'rfig-val', fill: C.brand }, svg); mt.textContent = `중앙 ${joFromMn(r.med)}`;
      const st = svgEl('text', { x: X(r.lo), y: y + 24, class: 'rfig-ax' }, svg);
      st.textContent = `${joFromMn(r.lo)} ~ ${joFromMn(r.hi)} · 증권사 ${r.n}곳${r.thin ? ' (3곳 미만)' : ''}`;
    });
    // v0.39.28 마우스를 가까이 대면: 그 해 증권사별 전망 목록(높은 순), 마우스에 가장 가까운 증권사는 굵게 + 점 강조
    const band = svgEl('rect', { x: 0, y: 0, width: SW, height: 0, fill: C.brand, opacity: 0.06, visibility: 'hidden', 'pointer-events': 'none' }, svg);
    svg.insertBefore(band, svg.firstChild);
    const tip = document.createElement('div'); tip.className = 'rfig-tip rfig-tip-list'; tip.hidden = true;
    plot.style.position = 'relative'; plot.appendChild(svg); plot.appendChild(tip);
    let atRow = -1, atPt = null;
    const reset = () => dots.forEach((ds) => (ds || []).forEach((d) => { d.c.setAttribute('r', 4.5); d.c.setAttribute('opacity', 0.45); }));
    const show = (i, vx) => {
      const r = rows[i]; if (!r) return;
      const ds = dots[i] || [];
      let near = null;
      if (ds.length && vx != null) near = ds.reduce((a, d) => (Math.abs(d.p.v - vx) < Math.abs(a.p.v - vx) ? d : a), ds[0]);
      if (atRow === i && atPt === near && !tip.hidden) return;
      atRow = i; atPt = near;
      reset();
      ds.forEach((d) => d.c.setAttribute('opacity', 0.75));
      if (near) { near.c.setAttribute('r', 7.5); near.c.setAttribute('opacity', 1); }
      const y = T + i * RH + 22;
      band.setAttribute('y', y - RH / 2 + 4); band.setAttribute('height', RH - 4); band.setAttribute('visibility', 'visible');
      const list = ds.map((d) => d.p).sort((a, b) => b.v - a.v);
      tip.innerHTML = `<div class="rfig-tip-d">${esc(r.label)} · 증권사 ${esc(r.n)}곳 (높은 순)</div>`
        + (list.length ? list.map((p) => `<span class="${near && p === near.p ? 'on' : ''}${p.out ? ' out' : ''}">${near && p === near.p ? '▶ ' : ''}${esc(p.name)}${p.out ? ' <i class="rfig-out" title="' + esc(p.olab || '') + '">튀는 값</i>' : ''} <b>${esc(joFromMn(p.v))}</b> <small>${esc(String(p.date).slice(5))}</small></span>`).join('')
          : '<span>증권사별 숫자는 엔진을 다시 켜면 보여요</span>')
        + `<span class="mid">중앙값 <b>${esc(joFromMn(r.med))}</b> · 범위 ${esc(joFromMn(r.lo))} ~ ${esc(joFromMn(r.hi))}</span>`;
      tip.hidden = false;
      const rc = svg.getBoundingClientRect(), sc = rc.width / SW;
      const px = (near ? X(near.p.v) : X(r.med)) * sc, tw = tip.offsetWidth, th = tip.offsetHeight;
      tip.style.left = `${px + 16 + tw > rc.width ? Math.max(0, px - 16 - tw) : px + 16}px`;
      tip.style.top = `${Math.max(0, Math.min(y * sc - th / 2, rc.height - th))}px`;
    };
    const hide = () => { atRow = -1; atPt = null; reset(); band.setAttribute('visibility', 'hidden'); tip.hidden = true; };
    const at = (e) => {
      const rc = svg.getBoundingClientRect(), sx = ((e.clientX - rc.left) / rc.width) * SW, sy = ((e.clientY - rc.top) / rc.height) * H;
      const i = Math.floor((sy - T + 11) / RH);
      if (i < 0 || i >= rows.length || sx < L - 40) return hide();
      show(i, lo + ((sx - L) / (SW - L - R)) * (hi - lo));
    };
    svg.setAttribute('tabindex', '0');
    svg.addEventListener('pointermove', at);
    svg.addEventListener('pointerdown', at);
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', (e) => {   // 위·아래 = 연도, 왼·오른 = 증권사
      const r0 = atRow < 0 ? 0 : atRow, ds = (dots[r0] || []).map((d) => d.p.v).sort((a, b) => a - b);
      let k = atPt ? ds.indexOf(atPt.p.v) : Math.floor(ds.length / 2);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const ni = Math.max(0, Math.min(rows.length - 1, r0 + (e.key === 'ArrowDown' ? 1 : -1))); show(ni, rows[ni].med); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); k = Math.max(0, Math.min(ds.length - 1, k + (e.key === 'ArrowRight' ? 1 : -1))); show(r0, ds.length ? ds[k] : rows[r0].med); }
      else if (e.key === 'Escape') hide();
    });
    svg.addEventListener('focus', () => { if (atRow < 0) show(0, rows[0].med); });
  }

  /* v0.40 「튀는 값」 (PM 2026-11-18): 엔진이 표시한 점(outlier)만 모아 원문 제목·쪽·인용을 그대로 보여 줌. 새 판단 없음 */
  function outBox(f, rows, ruleSrc) {
    const outs = rows.flatMap((r) => r.pts.filter((p) => p.out));
    if (!outs.length) return;
    const d = document.createElement('details'); d.className = 'rfig-outs'; d.open = true;
    d.innerHTML = `<summary><i class="rfig-out">튀는 값</i> ${esc(outs.length)}건 — 원문을 한 번 더 보세요</summary>`
      + (ruleSrc ? `<p class="rfig-outs-rule">${esc(ruleSrc.outlier_rule)}</p>` : '')
      + outs.map((p) => `<div class="rfig-outs-row"><div><b>${esc(p.fy)}년 · ${esc(p.name)} ${esc(joFromMn(p.v))}</b> <span>${esc(p.olab || '')}</span> <small>${esc(p.date)}</small></div>`
        + `${p.title ? `<div>보고서 제목 「${esc(p.title)}」${p.page ? ` · 숫자가 나온 곳 ${esc(p.page)}쪽` : ''}</div>` : ''}`
        + `${p.quote ? `<div class="rfig-outs-q">원문 표: ${esc(p.quote)}</div>` : ''}</div>`).join('');
    f.appendChild(d);
  }

  function consensus(box, list, opt = {}) {
    if (!box) return;
    box.innerHTML = '';
    const items = (list || []).filter((b) => num(b.median_mn) != null);
    if (!items.length) return;
    const mets = [...new Set(items.map((b) => b.metric))].sort((a, b) => (MET_ORDER.indexOf(a) + 99) % 99 - (MET_ORDER.indexOf(b) + 99) % 99 || a.localeCompare(b));
    const years = [...new Set(items.map((b) => b.fiscal_year))].sort();
    const get = (y, m) => items.find((b) => b.fiscal_year === y && b.metric === m);
    // ① 한눈에
    const top = document.createElement('div'); top.className = 'rfig-grid rfig-cons';
    for (const m of mets) {
      const rows = years.map((y) => get(y, m)).filter(Boolean).map((b) => ({ label: `${b.fiscal_year}년`, lo: num(b.min_mn), hi: num(b.max_mn), med: num(b.median_mn), n: b.n, thin: b.thin,
        pts: (b.points || []).map((p) => ({ v: num(p.value_mn), name: p.broker, date: p.date, out: !!p.outlier, olab: p.outlier_label, title: p.title, page: p.page, quote: p.quote, fy: b.fiscal_year })).filter((p) => p.v != null) }));
      if (!rows.length) continue;
      const lab = rows.length ? (get(years[0], m) || items.find((b) => b.metric === m)).metric_label || m : m;
      const f = frame({ title: `${lab} — 연도별 증권사 전망`, sub: `${opt.asOf ? opt.asOf + ' 기준 · ' : ''}증권사마다 그날까지 낸 최신 전망 · 컨센서스 아님`,
        legend: [{ name: '중앙값', color: C.brand }, { name: '증권사 한 곳', color: 'rgba(176,48,110,.45)' }, { name: '최저~최고', color: '#E7B6CC' }],
        note: '줄에 마우스를 가까이 대면 그해 증권사별 전망이 높은 순으로 보이고, 마우스에 가장 가까운 증권사가 ▶로 표시돼요. 외부 전망을 모은 기록이며 사실이 아닙니다.' });
      strip(f.querySelector('.rfig-plot'), rows, `${lab} 연도별 증권사 전망 분포`);
      outBox(f, rows, items.find((b) => b.metric === m && b.outlier_rule));
      top.appendChild(f);
    }
    box.appendChild(top);
    // ② 흐름 (연도 고르기)
    const hasSeries = items.some((b) => (b.series || []).length);
    if (!hasSeries) return;
    const wrap = document.createElement('div'); wrap.className = 'rfig-cons-trend';
    wrap.innerHTML = `<div class="rfig-yrs" role="tablist" aria-label="연도 고르기"><b>전망은 어떻게 바뀌어 왔나</b>${years.map((y, i) => `<button type="button" role="tab" data-y="${esc(y)}" aria-selected="${i === 0}">${esc(y)}년</button>`).join('')}</div><div class="rfig-grid rfig-cons2"></div>`;
    box.appendChild(wrap);
    const draw = (y) => {
      wrap.querySelectorAll('[data-y]').forEach((b) => b.setAttribute('aria-selected', String(String(b.dataset.y) === String(y))));
      const g = wrap.querySelector('.rfig-cons2'); g.innerHTML = '';
      for (const m of mets) {
        const b = get(y, m); if (!b || !(b.series || []).length) continue;
        const S = b.series;
        const f = frame({ title: `${y}년 ${b.metric_label || m} — 전망 범위와 중앙값`, sub: '날짜별로 그날까지 나온 증권사 최신 전망',
          legend: [{ name: '중앙값', color: C.brand }, { name: '최저~최고 범위', color: '#E7B6CC' }],
          note: '빈 점 = 증권사 3곳 미만이라 대표성이 약한 날.' });
        g.appendChild(f);
        timeChart(f.querySelector('.rfig-plot'), {
          dates: S.map((s) => s.date), height: 250, yfmt: joFromMn,
          tipExtra: (i) => `<span>증권사 <b>${esc(S[i].n)}곳</b>${S[i].thin ? ' (3곳 미만)' : ''} · 범위 ${esc(joFromMn(num(S[i].min)))} ~ ${esc(joFromMn(num(S[i].max)))}</span>`,
          band: { lo: S.map((s) => num(s.min)), hi: S.map((s) => num(s.max)), color: C.brand },
          lines: [{ name: '중앙값', color: C.brand, values: S.map((s) => num(s.median)), width: 2.4, dots: true, hollow: S.map((s) => !!s.thin) }],
          aria: `${y}년 ${b.metric_label} 증권사 전망 중앙값 추이`,
        });
      }
    };
    wrap.querySelectorAll('[data-y]').forEach((b) => b.addEventListener('click', () => draw(Number(b.dataset.y))));
    draw(years[0]);
  }

  window.RFig = { render, forecast, batch, consensus };
})();
