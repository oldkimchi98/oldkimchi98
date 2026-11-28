// 숙련자 홈 화면 전용 동작

// 시장 지표 카드
document.getElementById('kpi').innerHTML = DATA.indices.map((d) => `
  <div class="card"><span class="name">${d.name}</span><b class="num">${d.value}</b><small class="num ${d.up ? 'up' : 'down'}">${arrow(d.up)} ${d.change}</small></div>`).join('');

// 관심 종목 행: 종목명은 링크, 행 아무 곳이나 눌러도 이동
document.getElementById('rows').innerHTML = DATA.etfs.map((e) => `
  <tr data-href="${URLS.stock}?id=${e.id}">
    <td><a href="${URLS.stock}?id=${e.id}"><b>${e.name}</b></a><small>${e.type} · 총보수 ${e.stats['총보수']}</small></td>
    <td class="spark hide-m">${lineChart(e.history.slice(-6), { color: e.up ? '#D42F40' : '#2F6BEA', height: 30, fill: false })}</td>
    <td class="r num">${e.price}</td>
    <td class="r num ${e.up ? 'up' : 'down'}">${arrow(e.up)} ${e.change}</td>
    <td class="hide-m"><span class="sig">${e.signal}</span></td>
  </tr>`).join('');
document.querySelectorAll('tbody tr').forEach((tr) => tr.addEventListener('click', () => (location.href = tr.dataset.href)));
