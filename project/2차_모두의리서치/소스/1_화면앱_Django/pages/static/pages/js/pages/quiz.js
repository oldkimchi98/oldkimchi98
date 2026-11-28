// 모드 추천 3문제 화면 전용 동작

const box = document.getElementById('box');
const answers = [];   // 문제별로 고른 보기 번호
let now = 0;          // 지금 보고 있는 문제 번호(0부터)
let shownPct = 0;     // 바로 전 화면의 진행률: 새로 그린 막대가 여기서 출발해야 움직임이 보임

// 문제 하나 그리기
function showQuestion() {
  const item = DATA.quiz[now];
  const last = now === DATA.quiz.length - 1;
  const pct = (now / DATA.quiz.length) * 100;
  box.innerHTML = `
    <div class="qn"><span>문제 ${now + 1} / ${DATA.quiz.length}</span><span>약 1분</span></div>
    <div class="bar" role="progressbar" aria-label="진행률" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><div style="--p:${shownPct}"></div></div>
    <h2>${item.q}</h2>
    <div class="ans">${item.options.map(([text], i) => `
      <button type="button" data-i="${i}" aria-pressed="${answers[now] === i}"><span class="k">${'ABC'[i]}</span>${text}</button>`).join('')}
    </div>
    <div class="nav2">
      <button class="btn" id="prev" ${now === 0 ? 'disabled' : ''}><i class="ti ti-arrow-left" aria-hidden="true"></i>이전 문제</button>
      <button class="btn btn-v" id="next" ${answers[now] === undefined ? 'disabled' : ''}>${last ? '결과 보기' : '다음 문제'}</button>
    </div>
    <p class="hint" id="pickHint" ${answers[now] === undefined ? '' : 'hidden'}>보기 하나를 고르면 다음으로 넘어갈 수 있어요.</p>`;

  // 진행 막대: 전 진행률로 한 번 그린 뒤 새 진행률로 바꿔야 CSS 전환이 일어남
  const fill = box.querySelector('.bar div');
  fill.getBoundingClientRect();
  fill.style.setProperty('--p', pct);
  shownPct = pct;

  // 보기 선택: 고른 보기만 강조하고 "다음" 버튼을 켠다
  box.querySelectorAll('.ans button').forEach((b) => b.addEventListener('click', () => {
    answers[now] = Number(b.dataset.i);
    box.querySelectorAll('.ans button').forEach((x) => x.setAttribute('aria-pressed', x === b));
    document.getElementById('next').disabled = false;
    document.getElementById('pickHint').hidden = true;
  }));
  document.getElementById('prev').addEventListener('click', () => { now--; showQuestion(); });
  document.getElementById('next').addEventListener('click', () => {
    if (last) showResult(); else { now++; showQuestion(); }
  });
}

// 결과: 점수 합계 4점 이상이면 숙련자 추천
function showResult() {
  const score = answers.reduce((sum, a, i) => sum + DATA.quiz[i].options[a][1], 0);
  const rec = score >= 4 ? 'expert' : 'beginner';
  const name = { beginner: '입문자', expert: '숙련자' };
  box.innerHTML = `
    <div class="result">
      <div class="big"><i class="ti ${rec === 'expert' ? 'ti-chart-candle' : 'ti-school'}" aria-hidden="true"></i></div>
      <h2 class="reveal" style="--i:0;--d:100ms">${name[rec]} 모드를 추천해요</h2>
      <p class="reveal" style="--i:1;--d:100ms">점수 ${score} / 6점. ${rec === 'expert' ? '지표 중심 화면이 더 편할 거예요.' : '학습 로드맵부터 시작하면 좋아요.'}</p>
      <div class="row reveal" style="--i:2;--d:100ms">
        <button class="btn btn-lg" data-level="${rec === 'expert' ? 'beginner' : 'expert'}">${rec === 'expert' ? '입문자' : '숙련자'}로 시작</button>
        <button class="btn btn-v btn-lg" data-level="${rec}">${name[rec]}로 시작하기</button>
      </div>
    </div>`;
  // 고른 모드 저장 → 해당 홈으로
  box.querySelectorAll('[data-level]').forEach((b) => b.addEventListener('click', () => {
    Store.set('level', b.dataset.level);
    location.href = homeUrl();
  }));
}

showQuestion();
