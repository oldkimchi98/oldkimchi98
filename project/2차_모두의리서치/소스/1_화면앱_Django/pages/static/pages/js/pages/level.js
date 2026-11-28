// 모드 선택 화면 전용 동작

const form = document.getElementById('pickForm');
const startBtn = document.getElementById('startBtn');
const label = { beginner: '입문자로 시작하기', expert: '경험자로 시작하기' };

// 예전에 고른 값이 있으면 그 카드를 미리 선택
const saved = Store.get('level', null);
if (saved) form.level.value = saved;
const setStartLabel = () => ((startBtn.querySelector('.mag-label') || startBtn).textContent = label[form.level.value]);   // 마그네틱 버튼은 글자가 .mag-label 안에 있음 (ui.js)
setStartLabel();

// 카드를 바꿔 고르면 버튼 글자도 바꾼다
form.addEventListener('change', setStartLabel);

// 시작 버튼: 모드 저장 → 맞는 홈으로 이동
form.addEventListener('submit', (e) => {
  e.preventDefault();
  Store.set('level', form.level.value);
  location.href = homeUrl();
});

// 건너뛰기: 입문자로 저장하고 이동
document.getElementById('skip').addEventListener('click', () => Store.set('level', 'beginner'));
