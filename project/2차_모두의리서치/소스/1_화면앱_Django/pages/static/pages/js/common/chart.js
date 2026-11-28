// 공통 차트: 숫자 배열을 SVG 선 차트로 그리기

/* ---------- 1. 선 차트: 숫자 배열을 SVG 선으로 바꿔 준다 (차트 라이브러리 없이) ---------- */
// values: 실제 값, forecast: {mid, low, high} 예측 값(선택). 반환값은 SVG 문자열.
function lineChart(values, { color = '#B0306E', forecast, height = 260, fill = true } = {}) {
  const all = forecast ? [...values, ...forecast.low, ...forecast.high] : values;
  const min = Math.min(...all), max = Math.max(...all);
  const total = values.length + (forecast ? forecast.mid.length - 1 : 0);
  const W = 1000, H = height, pad = Math.min(16, H * 0.12);   // 작은 차트에서도 그릴 공간이 남도록 여백을 높이에 비례
  const x = (i) => (i / (total - 1)) * W;
  const y = (v) => H - pad - ((v - min) / (max - min || 1)) * (H - pad * 2);
  const pts = (arr, start = 0) => arr.map((v, i) => `${x(start + i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');

  const grid = [0.25, 0.5, 0.75].map((r) => `<line x1="0" x2="${W}" y1="${H * r}" y2="${H * r}" class="grid"/>`).join('');
  const area = fill && !forecast ? `<polygon points="0,${H} ${pts(values)} ${W},${H}" fill="${color}" fill-opacity=".1"/>` : '';
  let pred = '';
  if (forecast) {
    const s = values.length - 1;  // 예측은 마지막 실제 값에서 이어진다
    // 예측 범위 = 위쪽 선을 따라 갔다가 아래쪽 선을 거꾸로 돌아오는 다각형
    const band = `${pts(forecast.high, s)} ${pts(forecast.low, s).split(' ').reverse().join(' ')}`;
    pred = `
      <polygon points="${band}" fill="#B0306E" fill-opacity=".14"/>
      <polyline points="${pts(forecast.mid, s)}" fill="none" stroke="#B0306E" stroke-width="3" stroke-dasharray="8 6" vector-effect="non-scaling-stroke"/>
      <line x1="${x(s)}" x2="${x(s)}" y1="0" y2="${H}" class="today" vector-effect="non-scaling-stroke"/>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:${H}px;display:block" preserveAspectRatio="none" role="img" aria-label="가격 흐름 차트">${grid}${area}${pred}
    <polyline points="${pts(values)}" fill="none" stroke="${forecast ? '#12152B' : color}" stroke-width="3" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
