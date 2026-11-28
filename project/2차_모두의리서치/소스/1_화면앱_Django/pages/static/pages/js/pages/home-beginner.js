// 입문자 홈 화면 전용 동작

// 진도: 학습 페이지에서 "완료"를 누른 단계 번호 목록
const done = Store.get('done', []);
const next = DATA.lessons.find((l) => !done.includes(l.step)) || DATA.lessons.at(-1);

document.getElementById('todayTitle').textContent = `오늘은 ${next.step}단계 "${next.title}" 차례예요`;
document.getElementById('progress').textContent = `7단계 중 ${done.length}단계 완료`;

// 로드맵 칸 그리기: 누르면 그 단계 학습 페이지로. 칸 위는 단계 그림(PC에서만 보임)
// 그림은 학습 배너와 같은 시리즈의 대표 그림 1장(lesson-art.js의 banner.thumb). 없으면 테두리로 자리만 표시
// 바로 아래 단계 제목이 글자로 있으므로 그림은 꾸밈용(alt 비움)
document.getElementById('road').innerHTML = DATA.lessons.map((l) => {
  const cls = done.includes(l.step) ? 'ok' : l.step === next.step ? 'now' : '';
  const note = cls === 'ok' ? '완료' : cls === 'now' ? '지금 배울 차례' : `${l.min}분`;
  const thumb = window.LESSON_ART?.[l.step]?.banner?.thumb;
  const pic = thumb
    ? `<img class="st-art st-pic" src="${thumb}" alt="" width="320" height="200" loading="lazy" decoding="async">`
    : window.LESSON_ART?.[l.step] ? '<div class="st-art" aria-hidden="true"></div>' : '';
  return `<a class="st ${cls}" href="${URLS.learn}?step=${l.step}">${pic}<span class="n">${l.step}</span><b>${l.title}</b><small>${note}</small></a>`;
}).join('');

// 시장 요약: 처음엔 임시 데이터로 그리고, 엔진의 실제 코스피가 오면 다시 그림 (v0.39.48, 첫 화면 index.js 2-4와 같은 /api/market/indices)
// live: null = 임시 데이터 / { upd, title, say } = 실제 지수
function drawKospi(k, dates, live) {
const mt = document.getElementById('marketTitle');
mt.querySelector('.temp')?.remove();
mt.insertAdjacentHTML('beforeend', live ? '<span class="temp" title="엔진 사본의 실제 종가 · 연구용">연구용</span>' : tempTag);
document.getElementById('upd').textContent = live ? live.upd : DATA.updatedAt;
if (live) { document.getElementById('upd').title = live.title; const say = document.querySelector('.chart .say'); if (say) say.textContent = live.say; }
document.getElementById('kospi').innerHTML = `${k.name} ${k.value} <span class="${k.up ? 'up' : 'down'}" style="font-size:18px">${arrow(k.up)} ${k.change}</span>`;
// 차트 값은 첫 화면 시장 카드와 같은 코스피 16거래일 종가(k.series)·날짜(DATA.marketDates)를 씀 → 마지막 값이 위 숫자(2,742.18)와 맞음
const kChart = { H: 160, values: k.series, active: -1, el: (id) => document.getElementById(id) };
kChart.el('kospiChart').innerHTML = lineChart(kChart.values, { color: '#D42F40', height: kChart.H });

// 차트 위 값 읽기 (첫 화면 index.js의 시장 카드와 같은 방식)
// 마우스·손가락은 가장 가까운 날짜에 붙고, 방향키는 하루씩 이동. 세로 안내선 + 가로 점선 + 점 + 말풍선(날짜·종가·전일 대비)
{
  const svg = kChart.el('kospiChart').querySelector('svg');
  const { H, values } = kChart;
  const W = 1000, pad = Math.min(16, H * 0.12);   // lineChart(chart.js)의 그림판 크기·여백과 같아야 점이 선 위에 놓임
  const min = Math.min(...values), max = Math.max(...values);
  const points = values.map((v, j) => [(j / (values.length - 1)) * W, H - pad - ((v - min) / (max - min || 1)) * (H - pad * 2)]);
  const DAYS = '일월화수목금토';
  const dateLabel = (s) => { const t = new Date(`${s}T00:00:00`); return `${t.getMonth() + 1}월 ${t.getDate()}일 (${DAYS[t.getDay()]})`; };
  const fmt = (v, sign) => (sign && v > 0 ? '+' : '') + v.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  svg.insertAdjacentHTML('beforeend', `
    <line id="kCursor" y1="0" y2="${H}" class="k-cursor" visibility="hidden"/>
    <line id="kLevel" x1="0" x2="${W}" class="k-level" visibility="hidden"/>`);
  svg.setAttribute('tabindex', '0');
  svg.setAttribute('aria-label', `${k.name} 최근 ${values.length}거래일 종가 차트 (${live ? '엔진 지수' : '임시 데이터'}). 왼쪽·오른쪽 방향키로 날짜별 값을 확인합니다`);

  const show = (j) => {
    j = Math.max(0, Math.min(points.length - 1, j));
    kChart.active = j;
    const [x, y] = points[j];
    ['x1', 'x2'].forEach((a) => kChart.el('kCursor').setAttribute(a, x));
    ['y1', 'y2'].forEach((a) => kChart.el('kLevel').setAttribute(a, y));
    kChart.el('kCursor').setAttribute('visibility', 'visible');
    kChart.el('kLevel').setAttribute('visibility', 'visible');

    const left = (x / W) * 100, top = (y / H) * 100;   // 그림판 비율(%)로 놓아 화면 폭이 바뀌어도 선 위에 그대로
    const point = kChart.el('kPoint');
    point.style.left = `${left}%`;
    point.style.top = `${top}%`;
    point.classList.add('on');

    // 말풍선 내용: 첫날은 비교할 전일 값이 이 차트에 없으므로 등락 대신 안내
    const v = values[j], prev = values[j - 1];
    kChart.el('kTipDate').textContent = `${dateLabel(dates[j])} 종가`;
    kChart.el('kTipValue').textContent = fmt(v);
    const change = kChart.el('kTipChange');
    let spoken;
    if (prev === undefined) {
      change.textContent = '';
      change.className = 'num';
      kChart.el('kTipBase').textContent = '차트의 첫 거래일';
      spoken = '차트의 첫 거래일';
    } else {
      const diff = v - prev, pct = (diff / prev) * 100;
      change.textContent = `${diff ? arrow(diff > 0) : '-'} ${fmt(Math.abs(diff))} (${fmt(pct, true)}%)`;
      change.className = `num ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}`;
      kChart.el('kTipBase').textContent = '전일 대비';
      spoken = `전일 대비 ${diff > 0 ? '상승' : diff < 0 ? '하락' : '보합'} ${fmt(Math.abs(diff))}, ${fmt(pct, true)}%`;
    }

    // 말풍선 위치: 점 옆 14px. 오른쪽 공간이 모자라면 왼쪽으로, 점이 위쪽이면 아래로 놓아 선을 덜 가림
    const tip = kChart.el('kTip');
    const plot = svg.getBoundingClientRect();
    const px = (left / 100) * plot.width, py = (top / 100) * plot.height;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    const tx = px + 14 + tw <= plot.width ? px + 14 : px - 14 - tw;
    const ty = Math.max(0, Math.min(plot.height - th, py < plot.height / 2 ? py + 12 : py - 12 - th));
    const first = !tip.classList.contains('on');
    if (first) tip.style.transition = 'none';   // 처음 나타날 때는 제자리에서 바로 (구석에서 날아오지 않게)
    tip.style.transform = `translate(${Math.round(tx)}px, ${Math.round(ty)}px)`;
    if (first) { void tip.offsetWidth; tip.style.transition = ''; }
    tip.classList.add('on');

    kChart.el('kRead').textContent = `${k.name} ${dateLabel(dates[j])} 종가 ${fmt(v)}, ${spoken}`;
  };
  const hide = () => {
    kChart.active = -1;
    kChart.el('kCursor').setAttribute('visibility', 'hidden');
    kChart.el('kLevel').setAttribute('visibility', 'hidden');
    kChart.el('kPoint').classList.remove('on');
    kChart.el('kTip').classList.remove('on');
    kChart.el('kRead').textContent = '';
  };
  const indexAt = (clientX) => {             // 마우스 가로 위치 → 가장 가까운 날짜 번호
    const r = svg.getBoundingClientRect();
    return Math.round(((clientX - r.left) / r.width) * (points.length - 1));
  };
  svg.addEventListener('pointermove', (e) => show(indexAt(e.clientX)));
  svg.addEventListener('pointerdown', (e) => show(indexAt(e.clientX)));
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });   // 손가락은 뗀 뒤에도 값이 남아 읽을 수 있게
  svg.addEventListener('focus', () => { if (kChart.active < 0) show(points.length - 1); });  // 키보드로 들어오면 오늘 값부터
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', (e) => {
    const keys = { ArrowLeft: kChart.active - 1, ArrowRight: kChart.active + 1, Home: 0, End: points.length - 1 };
    if (e.key in keys) { e.preventDefault(); show(keys[e.key]); }
    else if (e.key === 'Escape') hide();
  });
}
}
drawKospi(DATA.indices[0], DATA.marketDates, null);
fetch('/api/market/indices?days=16', { credentials: 'same-origin' })
  .then((r) => (r.ok ? r.json() : null))
  .then((m) => {
    const x = m && Array.isArray(m.indices) && (m.indices.find((i) => /코스피/.test(i.name) && !/200/.test(i.name)) || m.indices[0]);
    if (!x || !Array.isArray(x.closes) || x.closes.length < 2) return;   // 엔진이 꺼져 있으면 임시 값과 「임시」 표시를 그대로 둠
    const f2 = (v) => Number(v).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const pct = x.change_pct || 0;
    const t = new Date(`${m.last_usable_date}T00:00:00`);
    const kk = { name: x.name, series: x.closes, value: f2(x.last), change: `${f2(Math.abs(pct))}%`, up: pct >= 0 };
    drawKospi(kk, x.dates, {
      upd: `${t.getMonth() + 1}월 ${t.getDate()}일 종가 기준`,
      title: `엔진 사본 ${m.source?.snapshot || ''} · ${m.origin || ''}`,
      say: `${x.name}가 전날보다 ${f2(Math.abs(pct))}% ${pct > 0 ? '올랐어요' : pct < 0 ? '내렸어요' : '그대로예요'}`,
    });
  })
  .catch(() => {});

// 추천 질문
const questions = ['총보수가 뭐야? 쉽게 알려줘', '처음 공부하기 좋은 ETF는?', '코스피가 오르면 나한테 무슨 의미야?'];
document.getElementById('qs').innerHTML = questions.map((q) => `
  <a href="${URLS.chat}?q=${encodeURIComponent(q)}"><i class="ti ti-message-question" aria-hidden="true"></i>${q}<i class="ti ti-chevron-right" aria-hidden="true"></i></a>`).join('');
