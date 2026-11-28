// AI에게 질문 화면 전용 동작

const thread = document.getElementById('thread');
const input = document.getElementById('askInput');

// 말풍선 만들기: 사용자 글은 textContent로 넣어 HTML 주입(XSS)을 막는다
function addQuestion(text) {
  const el = document.createElement('div');
  el.className = 'q';
  el.textContent = text;
  thread.append(el);
}
function addAnswer({ answer, sources, related = [] }) {
  const el = document.createElement('div');
  el.className = 'a';
  el.innerHTML = `<span class="ai-badge" aria-hidden="true">AI</span>
    <div class="a-col"><div class="bd"><div class="steps"><span>참고서 검색</span><span>답변 정리</span><span>임시 응답</span></div><p></p></div></div>`;
  el.querySelector('p').textContent = answer;
  // 답변 아래 '이어서 물어보기': 이 답과 이어지는 질문 버튼. 누르면 그 질문을 바로 보냄
  if (related.length) {
    const rel = document.createElement('div');
    rel.className = 'rel';
    rel.setAttribute('role', 'group');
    rel.setAttribute('aria-label', '이어서 물어보기');
    related.forEach((q) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = '<i class="ti ti-corner-down-right" aria-hidden="true"></i>';
      b.append(q);
      b.addEventListener('click', () => ask(q));
      rel.append(b);
    });
    el.querySelector('.a-col').append(rel);
  }
  thread.append(el);
  // 근거 문서 패널 갱신 (임시 데이터라 innerHTML 사용)
  document.getElementById('sources').innerHTML = sources.map(([title, kind, sim]) => `
    <div class="doc" style="margin-bottom:10px"><span class="sim">${sim.toFixed(2)}</span><b>${title}</b><small>${kind}</small></div>`).join('');
  el.scrollIntoView({ behavior: 'smooth', block: 'end' });
}

// 질문 보내기: 키워드가 맞는 임시 답변을 찾고, 없으면 기본 안내
function ask(text) {
  text = text.trim();
  if (!text) { input.focus(); return; }
  document.getElementById('start')?.remove();
  addQuestion(text);
  input.value = '';
  const hit = DATA.chat.find((c) => text.includes(c.keyword)) || DATA.chatFallback;
  setTimeout(() => addAnswer(hit), 500);   // 실제로는 서버 응답을 기다리는 시간
}
document.getElementById('askForm').addEventListener('submit', (e) => { e.preventDefault(); ask(input.value); });

// 예시 질문 버튼
const examples = ['ETF 총보수가 뭐야?', '처음 공부하기 좋은 ETF는?', '추적 오차가 크면 나빠?'];
document.getElementById('examples').innerHTML = examples.map((q) => `<button type="button">${q}</button>`).join('');
document.querySelectorAll('#examples button').forEach((b) => b.addEventListener('click', () => ask(b.textContent)));

// 다른 페이지에서 ?q=질문 으로 넘어오면 바로 질문
if (param('q')) ask(param('q'));
