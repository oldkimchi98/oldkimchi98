// 보고서 평가 화면 전용 동작

const show = (n) => {
  // 지금 단계만 보이고, 단계 표시도 함께 갱신
  [1, 2, 3].forEach((i) => (document.getElementById('step' + i).hidden = i !== n));
  document.querySelectorAll('#flow li').forEach((li, i) => {
    li.className = i + 1 === n ? 'on' : i + 1 < n ? 'ok' : '';
    li.toggleAttribute('aria-current', i + 1 === n);
  });
};

// 1 → 파일을 고르면 이름을 보여 주고 "평가 시작" 버튼을 켠다
const fileInput = document.getElementById('fileInput');
fileInput.addEventListener('change', () => {
  const f = fileInput.files[0];
  document.getElementById('fileName').textContent = f ? `선택한 파일: ${f.name}` : '';  // 사용자 파일명은 textContent로 안전하게
  document.getElementById('startBtn').disabled = !f;
  document.getElementById('startHint').hidden = !!f;
});

// 2 → 잠깐 "평가 중"을 보여 준 뒤 3 결과로
document.getElementById('startBtn').addEventListener('click', () => {
  show(2);
  setTimeout(renderResult, 1200);
});

function renderResult() {
  const r = DATA.review;
  const max = 20;
  document.getElementById('step3').innerHTML = `
    <div class="card sum">
      <div class="ring"><svg viewBox="0 0 100 100" width="170" height="170"><circle cx="50" cy="50" r="42" fill="none" stroke="#EFF0F6" stroke-width="9"/>
        <circle class="val" cx="50" cy="50" r="42" fill="none" stroke="#B0306E" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(r.score / 100) * 264} 264"/></svg>
        <div><b>${r.score}</b><span class="muted">100점 만점 <span class="temp">임시</span></span></div></div>
      <div>${r.criteria.map(([name, s], i) => `
        <div class="cr"><span>${name}</span><div class="bar"><div class="${s < 14 ? 'low' : ''}" style="width:${(s / max) * 100}%;--i:${i}"></div></div><span class="num">${s}</span></div>`).join('')}</div>
    </div>
    ${r.feedback.map((f, i) => `
      <article class="card fb ${f.level} reveal" style="--i:${i};--d:300ms">
        <span class="chip">${{ must: '꼭 수정', tip: '보완 추천', good: '잘한 점' }[f.level]}</span>
        <h3>${f.title}</h3>
        ${f.before ? `<div class="diff"><div class="b"><span>현재 문장</span>${f.before}</div><div class="a"><span>수정 제안</span>${f.after}</div></div>` : `<p class="muted">${f.text}</p>`}
      </article>`).join('')}
    <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn" id="again">다른 보고서 올리기</button><a class="btn btn-v" href="${URLS.learn}?step=3">관련 학습 보기</a></div>`;
  show(3);
  document.getElementById('again').addEventListener('click', () => {
    fileInput.value = '';
    fileInput.dispatchEvent(new Event('change'));
    show(1);
  });
}

show(1);
