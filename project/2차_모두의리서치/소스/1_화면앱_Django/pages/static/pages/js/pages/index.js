// 랜딩(첫 화면) 화면 전용 동작

/* ---------- 1. 머리글 (로고는 index.html에 이미지로 바로 들어 있음) ---------- */
addGlide($('.plain-top .right'), '.link', 'link-line', true);   // 상단 링크 밑줄이 마우스를 따라 이동 (layout.js)

/* ---------- 2. 오늘의 시장 카드 ---------- */
const mk = {
  W: 500, H: 150, PAD: 14,                 // 차트 그림판 크기와 위아래 여백 (svg viewBox와 같음)
  selected: 0,                             // 지금 고른 지수 번호
  points: [],                              // 차트 점 좌표 [x, y]
  active: -1,                              // 지금 말풍선으로 보는 날짜 번호 (-1이면 안 보는 중)
  el: (id) => document.getElementById(id),
};
const DAYS = '일월화수목금토';
const dateLabel = (s, withDay) => {        // '2026-10-21' → '10월 21일' 또는 '10월 21일 (수)'
  const t = new Date(`${s}T00:00:00`);
  return `${t.getMonth() + 1}월 ${t.getDate()}일${withDay ? ` (${DAYS[t.getDay()]})` : ''}`;
};
const fmt = (v, sign) => (sign && v > 0 ? '+' : '') +
  v.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

document.getElementById('upd').textContent = DATA.updatedAt.replace(' (임시)', '');   // "임시"는 옆 표시로 대신함

// 2-1. 지수 탭 버튼 만들기 (엔진 실제 지수가 오면 다시 만든다 → 2-4)
const dates = (d) => d.dates || DATA.marketDates;   // 실제 지수는 지수마다 날짜를 갖고 옴
mk.live = false;
function drawTabs() {
  mk.el('mkTabs').innerHTML = DATA.indices.map((d, i) =>
    `<button type="button" data-market="${i}" aria-pressed="false"><span class="name">${d.name}</span></button>`).join('');
}
drawTabs();
mk.el('mkTabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-market]');
  if (b) drawMarket(Number(b.dataset.market));
});

// 2-2. 고른 지수 그리기: 숫자·등락 → 차트 선·면 → 한 줄 설명
function drawMarket(i) {
  mk.selected = i;
  const d = DATA.indices[i];
  const min = Math.min(...d.series), max = Math.max(...d.series);
  mk.points = d.series.map((v, j) => [
    (j / (d.series.length - 1)) * mk.W,
    mk.H - mk.PAD - ((v - min) / (max - min || 1)) * (mk.H - mk.PAD * 2),
  ]);
  const line = mk.points.map((p, j) => `${j ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  mk.el('mkLine').setAttribute('d', line);
  mk.el('mkArea').setAttribute('d', `${line} L${mk.W},${mk.H} L0,${mk.H} Z`);
  mk.el('mkChart').setAttribute('aria-label',
    `${d.name} 최근 ${d.series.length}거래일 종가 차트 (${mk.live ? '엔진 지수' : '임시 데이터'}). 왼쪽·오른쪽 방향키로 날짜별 값을 확인합니다`);
  mk.el('mkFrom').textContent = dateLabel(dates(d)[0]);
  mk.el('mkTo').textContent = dateLabel(dates(d)[dates(d).length - 1]);

  mk.el('mkName').textContent = d.name;
  mk.el('mkValue').textContent = d.value;
  const change = mk.el('mkChange');
  change.textContent = `${arrow(d.up)} ${d.change}`;
  change.className = `num mk-change ${d.up ? 'up' : 'down'}`;
  mk.el('mkNote').textContent = d.note;

  mk.el('mkTabs').querySelectorAll('[data-market]').forEach((b) =>
    b.setAttribute('aria-pressed', String(Number(b.dataset.market) === i)));
  hidePoint();
}

// 2-3. 차트 위 값 읽기: 마우스·손가락은 가장 가까운 날짜에 붙고(snap), 방향키는 하루씩 이동
//      보여 주는 것: 세로 안내선(어느 날짜인지) + 가로 점선(그 값의 높이) + 말풍선(날짜·종가·전일 대비)
function showPoint(j) {
  const d = DATA.indices[mk.selected];
  const n = mk.points.length;
  j = Math.max(0, Math.min(n - 1, j));
  mk.active = j;
  const [x, y] = mk.points[j];
  ['x1', 'x2'].forEach((k) => mk.el('mkCursor').setAttribute(k, x));
  ['y1', 'y2'].forEach((k) => mk.el('mkLevel').setAttribute(k, y));
  mk.el('mkCursor').setAttribute('visibility', 'visible');
  mk.el('mkLevel').setAttribute('visibility', 'visible');

  // 점: 그림판 비율(%)로 놓아 화면 폭이 바뀌어도 선 위에 그대로 있음
  const left = (x / mk.W) * 100, top = (y / mk.H) * 100;
  const point = mk.el('mkPoint');
  point.style.left = `${left}%`;
  point.style.top = `${top}%`;
  point.classList.add('on');

  // 말풍선 내용: 첫날은 비교할 전일 값이 이 차트에 없으므로 등락 대신 안내
  const v = d.series[j], prev = d.series[j - 1];
  mk.el('mkTipDate').textContent = `${dateLabel(dates(d)[j], true)} 종가`;
  mk.el('mkTipValue').textContent = fmt(v);
  const change = mk.el('mkTipChange');
  let spoken;
  if (prev === undefined) {
    change.textContent = '';
    change.className = 'num';
    mk.el('mkTipBase').textContent = '차트의 첫 거래일';
    spoken = '차트의 첫 거래일';
  } else {
    const diff = v - prev, pct = (diff / prev) * 100;
    const dir = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
    change.textContent = `${diff ? arrow(diff > 0) : '-'} ${fmt(Math.abs(diff))} (${fmt(pct, true)}%)`;
    change.className = `num ${dir}`;
    mk.el('mkTipBase').textContent = '전일 대비';
    spoken = `전일 대비 ${diff > 0 ? '상승' : diff < 0 ? '하락' : '보합'} ${fmt(Math.abs(diff))}, ${fmt(pct, true)}%`;
  }

  // 말풍선 위치: 점 옆 14px. 오른쪽 공간이 모자라면 왼쪽으로, 점이 위쪽이면 아래로 놓아 선을 덜 가림
  const tip = mk.el('mkTip');
  const plot = mk.el('mkPlot').getBoundingClientRect();
  const px = (left / 100) * plot.width, py = (top / 100) * plot.height;
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  const tx = px + 14 + tw <= plot.width ? px + 14 : px - 14 - tw;
  const ty = Math.max(0, Math.min(plot.height - th, py < plot.height / 2 ? py + 12 : py - 12 - th));
  const first = !tip.classList.contains('on');
  if (first) tip.style.transition = 'none';   // 처음 나타날 때는 제자리에서 바로 (구석에서 날아오지 않게)
  tip.style.transform = `translate(${Math.round(tx)}px, ${Math.round(ty)}px)`;
  if (first) { void tip.offsetWidth; tip.style.transition = ''; }
  tip.classList.add('on');

  mk.el('mkRead').textContent = `${d.name} ${dateLabel(dates(d)[j], true)} 종가 ${fmt(v)}, ${spoken}`;
}
function hidePoint() {
  mk.active = -1;
  mk.el('mkCursor').setAttribute('visibility', 'hidden');
  mk.el('mkLevel').setAttribute('visibility', 'hidden');
  mk.el('mkPoint').classList.remove('on');
  mk.el('mkTip').classList.remove('on');
  mk.el('mkRead').textContent = '';
}
const indexAt = (clientX) => {             // 마우스 가로 위치 → 가장 가까운 날짜 번호
  const r = mk.el('mkChart').getBoundingClientRect();
  return Math.round(((clientX - r.left) / r.width) * (mk.points.length - 1));
};
const chart = mk.el('mkChart');
chart.addEventListener('pointermove', (e) => showPoint(indexAt(e.clientX)));
chart.addEventListener('pointerdown', (e) => showPoint(indexAt(e.clientX)));
chart.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hidePoint(); });   // 손가락은 뗀 뒤에도 값이 남아 읽을 수 있게
chart.addEventListener('focus', () => { if (mk.active < 0) showPoint(mk.points.length - 1); });  // 키보드로 들어오면 오늘 값부터 (클릭이면 누른 날짜 유지)
chart.addEventListener('blur', hidePoint);
chart.addEventListener('keydown', (e) => {
  const keys = { ArrowLeft: mk.active - 1, ArrowRight: mk.active + 1, Home: 0, End: mk.points.length - 1 };
  if (e.key in keys) { e.preventDefault(); showPoint(keys[e.key]); }
  else if (e.key === 'Escape') hidePoint();
});

drawMarket(0);

// 2-4. 엔진의 실제 지수로 바꾸기 (v0.39.8, PM 2026-11-16)
//      엔진 사본의 코스피·코스닥 종가를 받아 카드를 다시 그린다. 엔진이 꺼져 있으면 위의 임시 값과 「임시」 표시를 그대로 둔다.
//      S&P 500·원/달러는 엔진에 아직 없어 실제 지수가 오면 탭에서 뺀다(예시 값과 실제 값을 섞지 않음).
fetch('/api/market/indices?days=16', { credentials: 'same-origin' })
  .then((r) => (r.ok ? r.json() : null))
  .then((m) => {
    if (!m || !Array.isArray(m.indices) || !m.indices.length) return;
    DATA.indices = m.indices.map((x) => ({
      name: x.name, note: x.note, series: x.closes, dates: x.dates,
      value: fmt(x.last), change: `${fmt(Math.abs(x.change_pct || 0))}%`, up: (x.change_pct || 0) >= 0,
    }));
    mk.live = true;
    const badge = document.querySelector('.market .temp');
    if (badge) { badge.textContent = '연구용'; badge.title = `${m.origin} · ${m.note}`; }
    mk.el('upd').textContent = `${dateLabel(m.last_usable_date)} 종가 기준`;
    mk.el('upd').title = `엔진 사본 ${m.source.snapshot} · ${m.origin}`;
    drawTabs();
    drawMarket(0);
  })
  .catch(() => {});

/* ---------- 3. 이미 모드를 고른 적이 있으면 "이어서 하기"로 홈에 바로 보낸다 ---------- */
// v0.39.48 새 메뉴: 「시작하기」 → 무엇부터 하지?, 「이어서 하기」 → 마지막에 보던 화면(layout.js가 navLast에 기억), 「학습 둘러보기」 → 배우기
if (document.documentElement.dataset.menu !== 'old') {
  const cta = document.getElementById('mainCta');
  const last = Store.get('navLast', null);
  const lab = (el, t) => { (el.querySelector('.mag-label') || el).textContent = t; };
  document.getElementById('topCta').href = URLS.start;
  if (last && typeof last === 'string' && last.startsWith('/')) { lab(cta, '이어서 하기'); cta.href = last; cta.title = '마지막에 보던 화면으로'; }
  else { lab(cta, '시작하기'); cta.href = URLS.start; }
} else if (Store.get('level', null)) {
  const cta = document.getElementById('mainCta');
  (cta.querySelector('.mag-label') || cta).textContent = '이어서 하기';   // 마그네틱 버튼은 글자가 .mag-label 안에 있음 (ui.js)
  cta.href = homeUrl();
  document.getElementById('topCta').href = homeUrl();
}


/* ---------- 4. 나눔 막대 (v0.39.17, PM 2026-11-16) ----------
   시장 카드 왼쪽 변(나눔 막대)을 끌면 왼쪽 글 칸이 넓어지고 시장 카드가 좁아짐(반대도). 글 칸 글자는 칸 폭에 맞춰 커짐(CSS cqi).
   방향키 ←→ 24px씩, 두 번 누르면 처음(36%)으로. 고른 폭은 이 브라우저에 기억(비율로 저장해 창 크기가 바뀌어도 비슷하게) */
(() => {
  const bar = document.querySelector('.hero-split'), box = document.querySelector('.first-screen .hero-in');
  if (!bar || !box) return;
  const KEYS = 'heroSplit';
  const text = box.querySelector('.hero-text');
  const inner = () => { const cs = getComputedStyle(box); return box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); };
  const MIN_L = 360, MIN_R = 420;
  const set = (px, save) => {
    const w = inner(); if (w < MIN_L + MIN_R) return;
    px = Math.max(MIN_L, Math.min(w - MIN_R - 50, px));
    box.style.setProperty('--hero-left', `${Math.round(px)}px`);
    bar.setAttribute('aria-valuenow', String(Math.round((px / w) * 100)));
    if (save) Store.set(KEYS, +(px / w).toFixed(4));
  };
  const reset = () => { box.style.removeProperty('--hero-left'); Store.set(KEYS, null); bar.removeAttribute('aria-valuenow'); };
  bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100');
  const saved = Store.get(KEYS, null);
  if (saved) set(saved * inner(), false);
  window.addEventListener('resize', () => { const r = Store.get(KEYS, null); if (r) set(r * inner(), false); });
  let x0 = 0, w0 = 0;
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    x0 = e.clientX; w0 = text.getBoundingClientRect().width;
    bar.setPointerCapture(e.pointerId); bar.classList.add('drag'); document.body.classList.add('hero-dragging');
  });
  bar.addEventListener('pointermove', (e) => { if (bar.classList.contains('drag')) set(w0 + (e.clientX - x0), false); });
  const end = () => {
    if (!bar.classList.contains('drag')) return;
    bar.classList.remove('drag'); document.body.classList.remove('hero-dragging');
    set(text.getBoundingClientRect().width, true);
  };
  bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  bar.addEventListener('dblclick', reset);
  bar.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -24, ArrowRight: 24 }[e.key];
    if (d) { e.preventDefault(); set(text.getBoundingClientRect().width + d, true); }
    else if (e.key === 'Home' || e.key === 'Escape') { e.preventDefault(); reset(); }
  });
})();
