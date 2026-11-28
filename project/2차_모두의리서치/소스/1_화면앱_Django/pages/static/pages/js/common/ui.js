// 공통 안내·문장: 알림(토스트), 문장 단위 줄바꿈

/* ---------- 1. 알림(토스트): 아직 서버가 없는 기능을 눌렀을 때 짧게 안내 ---------- */
function toast(message) {
  let el = $('#toast');
  if (!el) {
    el = Object.assign(document.createElement('div'), { id: 'toast', role: 'status' });  // 화면 읽기 프로그램도 읽어 줌 (모양은 components.css)
    document.body.append(el);
    el.getBoundingClientRect();   // 닫힌 모양을 먼저 한 번 그려 둬야 처음 열 때도 올라오는 움직임이 보임
  }
  el.dataset.open = '';           // 열린 상태 → CSS가 아래에서 올라오게 함
  el.textContent = message;
  clearTimeout(el.timer);         // 열려 있는 중에 또 누르면 글만 바꾸고 시간을 다시 셈
  el.timer = setTimeout(() => delete el.dataset.open, 3500);
}

/* ---------- 2. 문장 줄바꿈: 두 문장 이상인 글은 문장이 끝날 때마다 다음 줄에서 시작 ----------
   이유: 한 문장의 끝과 다음 문장의 시작이 한 줄에 섞이면, 두 번째 문장이 줄 끝에서 애매하게 잘려 읽는 흐름이 끊김.
   문장 단위로 줄을 바꾸면 "한 줄 = 한 생각"이 되어 덩어리로 읽힘 (게슈탈트 근접성).
   방법: 글자(텍스트 노드)만 골라 ". " "? " "! " 뒤에 <br>을 넣는다. HTML 태그는 건드리지 않아 안전함. */
const SENTENCE_TARGETS = 'p, li, .memo, .eg, footer span';
const SENTENCE_END = /([.?!…])\s+(?=\S)/;     // 마침표 등 + 공백 + 다음 글자 = 문장 경계 (0.07% 같은 숫자는 공백이 없어 제외)

function breakSentences(root = document.body) {
  const boxes = root.matches?.(SENTENCE_TARGETS) ? [root] : root.querySelectorAll?.(SENTENCE_TARGETS) || [];
  boxes.forEach((box) => {
    if (box.closest('[data-keep-lines]')) return;          // 줄바꿈을 원하지 않는 곳은 data-keep-lines 표시
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((node) => {
      let m;
      while ((m = node.nodeValue.match(SENTENCE_END))) {
        const rest = node.splitText(m.index + m[0].length);  // 다음 문장을 새 텍스트로 분리
        node.nodeValue = node.nodeValue.trimEnd();           // 앞 문장 끝의 공백 제거
        node.after(document.createElement('br'));
        node = rest;
      }
    });
  });
}

/* ---------- 3. 마그네틱 버튼: 마우스가 버튼 위에 오면 버튼이 마우스 쪽으로 살짝 끌려감 ----------
   쓰는 곳: data-magnetic이 붙은 버튼 (첫 화면 큰 '시작하기'·'학습 둘러보기'·위쪽 '시작하기', 모드 선택 '시작하기')
   + 왼쪽 메뉴 항목(data-magnetic="x": 자주 쓰는 곳이라 가로로만, 최대 6px로 약하게)
   목적: 처음 오는 사람에게 "여기를 누르세요"를 손맛으로 알려 줌. 본문의 숫자·차트처럼 읽어야 하는 것에는 넣지 않음
   원리: 마우스와 버튼 중심의 거리(dx, dy)에 비율(--magnet-pull)을 곱해 그만큼 버튼을 옮김
         글자는 버튼보다 조금 더 움직여(1.5배) 입체감을 줌. 시간·곡선은 components.css, 숫자는 base.css 변수 */
function magnetic(root = document) {
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');   // PC 마우스만 (휴대폰 터치는 hover가 가짜로 생김)
  const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');      // 움직임 줄이기 설정이면 끔
  if (!finePointer.matches || lessMotion.matches) return;

  root.querySelectorAll('[data-magnetic]').forEach((btn) => {
    if (btn.dataset.magneticReady) return;              // 같은 버튼에 두 번 붙지 않게
    btn.dataset.magneticReady = '1';

    // 글자를 span으로 한 번 감싼다 → 글자만 따로 더 움직일 수 있음
    if (!btn.querySelector('.mag-label')) {
      const label = document.createElement('span');
      label.className = 'mag-label';
      label.append(...btn.childNodes);
      btn.append(label);
    }
    const label = btn.querySelector('.mag-label');
    const css = getComputedStyle(document.documentElement);
    const pull = parseFloat(css.getPropertyValue('--magnet-pull')) || 0.35;   // 따라가는 비율
    const xOnly = btn.dataset.magnetic === 'x';                               // data-magnetic="x": 가로로만 (세로로 붙은 메뉴끼리 닿지 않게)
    const max = xOnly ? (parseFloat(css.getPropertyValue('--magnet-max-menu')) || 6)
                      : (parseFloat(css.getPropertyValue('--magnet-max')) || 8);   // 최대 이동 거리(px)
    const clamp = (v) => Math.max(-max, Math.min(max, v));                    // 최대 거리를 넘지 않게 자름

    btn.addEventListener('pointermove', (e) => {
      const box = btn.getBoundingClientRect();
      const dx = e.clientX - (box.left + box.width / 2);    // 마우스가 버튼 중심에서 가로로 얼마나 떨어졌나
      const dy = xOnly ? 0 : e.clientY - (box.top + box.height / 2);    // 세로로 얼마나 떨어졌나 (가로 전용이면 0)
      btn.classList.add('is-magnet');                       // 따라가는 중: 짧고 부드러운 움직임
      btn.style.translate = `${clamp(dx * pull)}px ${clamp(dy * pull)}px`;
      label.style.translate = `${clamp(dx * pull * 0.5)}px ${clamp(dy * pull * 0.5)}px`;   // 글자는 버튼 위에서 반만큼 더 → 총 1.5배
    });
    btn.addEventListener('pointerleave', () => {
      btn.classList.remove('is-magnet');                    // 떠남: 길고 살짝 튕기며 제자리로
      btn.style.translate = '';
      label.style.translate = '';
    });
  });
}
