// 종목·ETF 상세 화면 전용 동작

// 주소의 ?id= 로 종목 찾기 (없으면 첫 번째 종목)
const etf = DATA.etfs.find((e) => e.id === param('id')) || DATA.etfs[0];
document.title = `${etf.name} | 모두의 리서치`;

// 종목 고르기 버튼
document.getElementById('picker').innerHTML = DATA.etfs.map((e) =>
  `<a href="?id=${e.id}" ${e.id === etf.id ? 'aria-current="page"' : ''}>${e.name}</a>`).join('');

// 이름·가격
document.getElementById('name').textContent = etf.name;
document.getElementById('type').textContent = `${etf.type} · ${DATA.updatedAt}`;
document.getElementById('price').textContent = etf.price;
document.getElementById('chg').innerHTML = `<span class="${etf.up ? 'up' : 'down'}">${arrow(etf.up)} ${etf.change}</span>`;

// 차트: 기간 버튼에 따라 최근 n개만 그림
const drawChart = (n) => (document.getElementById('chart').innerHTML = lineChart(etf.history.slice(-n), { forecast: etf.forecast, height: 280 }));
drawChart(16);
document.querySelectorAll('#period button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#period button').forEach((x) => x.setAttribute('aria-pressed', x === b));
  drawChart(Number(b.dataset.n));
}));

// 종목 정보·구성 종목
// 값이 숫자로 시작하면 숫자 글꼴(.num), 이름(S&P 500 등)이면 글자 글꼴(.name) — 좁은 숫자 글꼴에 영문이 들어가면 글자가 붙어 보임
const isNumber = (v) => /^[\d.+−-]/.test(v);
document.getElementById('stats').innerHTML = Object.entries(etf.stats).map(([k, v]) => `<div><span>${k}</span><b class="${isNumber(v) ? 'num' : 'name'}">${v}</b></div>`).join('');
document.getElementById('holds').innerHTML = etf.holdings.map(([n, w]) => `
  <div class="hold"><span>${n}</span><div class="bar"><div style="width:${(w / etf.holdings[0][1]) * 90}%"></div></div><span class="num r">${w}%</span></div>`).join('');

// 탭 전환: 누른 탭의 내용만 보이기
const tabs = document.querySelectorAll('[role="tab"]');
tabs.forEach((t) => t.addEventListener('click', () => {
  tabs.forEach((x) => {
    x.setAttribute('aria-selected', x === t);
    document.getElementById(x.getAttribute('aria-controls')).hidden = x !== t;
  });
}));

