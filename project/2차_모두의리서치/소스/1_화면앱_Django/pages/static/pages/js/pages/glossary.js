// 용어 사전 화면 전용 동작
// 용어 출처 세 곳을 한 목록으로 합친다
//   1) 학습 본문 밑줄 용어: data.js의 DATA.terms (ETF·투자 기초) → 입문
//   2) 학습 화면 오른쪽 용어 사전: glossary.js의 GLOSSARY (거래·차트·기업 가치·기업 소식, 그림 있음) → 입문
//   3) 숙련자 용어: glossary-pro.js의 GLOSSARY_PRO → 숙련

const BASIC = window.GLOSSARY;
const PRO = window.GLOSSARY_PRO;
const LESSON_CAT = 'ETF·투자 기초';
const LEVEL_NAME = { basic: '입문', pro: '숙련' };

// 학습 본문에서 [용어]로 처음 나오는 단계 → '기초 학습 N단계에서 보기' 링크
const lessonStep = (name) => DATA.lessons.find((l) => JSON.stringify(l).includes(`[${name}]`))?.step;

// 같은 이름이 두 곳에 있으면(호가) 그림이 있는 학습 패널 쪽만 남김
const panelNames = new Set(BASIC.terms.map((t) => t.term));
const TERMS = [
  ...Object.entries(DATA.terms).filter(([name]) => !panelNames.has(name)).map(([name, t], i) => ({
    id: `l${i}`, term: name, en: t.en, cat: LESSON_CAT, easy: t.easy, mark: t.mark, note: t.example, level: 'basic', step: lessonStep(name),
  })),
  ...BASIC.terms.map((t) => ({ ...t, level: 'basic' })),
  ...PRO.terms.map((t) => ({ ...t, level: 'pro' })),
];
const CATS = [LESSON_CAT, ...BASIC.cats, ...PRO.cats];

/* ---------- 형광펜: 쉬운 뜻에서 핵심 설명 구절(각 용어의 mark)만 칠함 (학습 패널과 같은 규칙) ----------
   입문 = 학습 패널 용어(glossary.js) + 학습 본문 용어(data.js의 terms), 숙련 = glossary-pro.js. 세 곳 모두 mark가 있음. 용어 이름과 같은 낱말을 자동으로 칠하던 방식은 뺌(2026-10-30) */
const highlight = (text, words = []) => {
  if (!words.length) return text;
  const re = new RegExp([...words].sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  return text.replace(re, '<mark class="gl-mark">$&</mark>');
};

/* ---------- 용어 하나: 이름·영어·난이도 → (그림) → 쉬운 뜻 → 계산식·비유·주의 → 링크 ---------- */
const extra = (t) => [
  t.formula && `<p class="gl-formula"><i class="ti ti-math-function" aria-hidden="true"></i><span>${t.formula}</span></p>`,
  t.note && `<p class="gl-note"><i class="ti ti-bulb" aria-hidden="true"></i><span>${t.note}</span></p>`,
  t.warn && `<p class="gl-warn"><i class="ti ti-alert-triangle" aria-hidden="true"></i><span>${t.warn}</span></p>`,
].filter(Boolean).join('');

const entry = (t) => `
  <article class="gl-entry" id="t-${t.id}" data-level="${t.level}"
    data-find="${`${t.term} ${t.en} ${t.easy}`.toLowerCase().replace(/"/g, '')}">
    <div class="gl-head">
      <div class="gl-name">
        <h4 class="gl-term">${t.term}</h4>
        <p class="gl-en">${t.en}</p>
      </div>
      <span class="gl-lv gl-lv-${t.level}">${LEVEL_NAME[t.level]}</span>
    </div>
    ${t.art ? `<img class="gl-art" src="${t.art.src}" alt="${t.art.alt}" width="320" height="200" loading="lazy" decoding="async">` : ''}
    <p class="gl-easy">${highlight(t.easy, t.mark)}</p>
    ${extra(t) ? `<div class="gl-extra">${extra(t)}</div>` : ''}
    <div class="gl-links">
      ${t.step ? `<a href="${URLS.learn}?step=${t.step}"><i class="ti ti-book-2" aria-hidden="true"></i>기초 학습 ${t.step}단계에서 보기</a>` : ''}
      <a href="${URLS.chat}?q=${encodeURIComponent(`${t.term} 더 자세히 알려줘`)}"><i class="ti ti-message-chatbot" aria-hidden="true"></i>AI에게 더 물어보기</a>
    </div>
  </article>`;

/* ---------- 분류별 묶음 + 분류 목차 ---------- */
const list = document.getElementById('glList');
list.innerHTML = CATS.map((c, i) => {
  const items = TERMS.filter((t) => t.cat === c);
  return `<section class="gl-sec" id="sec-${i}" aria-labelledby="sec-h-${i}">
    <h3 class="gl-sec-h" id="sec-h-${i}">${c}<span class="gl-sec-n num" data-n></span></h3>
    <div class="gl-grid">${items.map(entry).join('')}</div></section>`;
}).join('') + `<div class="gl-empty" id="glEmpty" hidden>
    <p>찾는 용어가 없습니다. 다른 낱말로 찾거나 AI에게 물어보세요.</p>
    <a class="btn" id="glAsk" href="${URLS.chat}"><i class="ti ti-message-chatbot" aria-hidden="true"></i>AI에게 물어보기</a></div>`;

/* ---------- 분류 목차: 분류 이름 = 접기 버튼, 누르면 그 분류의 단어 버튼이 나옴 (학습 화면 용어 사전과 같은 방식) ---------- */
// 처음에는 모두 접힌 채 시작. 단어 버튼에는 괄호 속 풀이를 뺀 짧은 이름(PER, FCF)만 쓰고 전체 이름은 aria-label·title로 남김
const cats = document.getElementById('glCats');
const shortName = (s) => s.replace(/\(.+\)$/, '');
cats.innerHTML = `<p class="gl-cats-h">분류</p>` + CATS.map((c, i) => `
  <div class="gl-group" data-sec="sec-${i}">
    <button type="button" class="gl-fold" aria-expanded="false" aria-controls="gj-${i}">
      <span>${c}</span><span class="num" data-n></span><i class="ti ti-chevron-down" aria-hidden="true"></i></button>
    <div class="gl-jumps" id="gj-${i}" hidden>${TERMS.filter((t) => t.cat === c).map((t) => `
      <button type="button" class="gl-jump" data-id="${t.id}" ${shortName(t.term) !== t.term ? `aria-label="${t.term}" title="${t.term}"` : ''}>${shortName(t.term).replace(/\//g, '/<wbr>')}</button>`).join('')}</div>
  </div>`).join('');

/* ---------- 찾기: 검색어 + 난이도로 거르고, 개수를 다시 셈 ---------- */
const search = document.getElementById('glSearch');
const levelBtns = [...document.querySelectorAll('#glLevel button')];
let level = 'all';

function apply() {
  const q = search.value.trim().toLowerCase();
  let total = 0;
  document.querySelectorAll('.gl-sec').forEach((sec) => {
    let n = 0;
    sec.querySelectorAll('.gl-entry').forEach((e) => {
      const show = (level === 'all' || e.dataset.level === level) && (!q || e.dataset.find.includes(q));
      e.hidden = !show;
      if (show) n += 1;
    });
    sec.hidden = n === 0;
    sec.querySelector('[data-n]').textContent = n;
    const group = cats.querySelector(`[data-sec="${sec.id}"]`);
    group.hidden = n === 0;                      // 결과가 없는 분류는 목차에서도 숨김
    group.querySelector('[data-n]').textContent = n;
    // 걸러져 숨은 용어는 단어 버튼도 숨김
    group.querySelectorAll('.gl-jump').forEach((b) => (b.hidden = document.getElementById(`t-${b.dataset.id}`).hidden));
    total += n;
  });
  document.getElementById('glEmpty').hidden = total > 0;
  document.getElementById('glAsk').href = `${URLS.chat}?q=${encodeURIComponent(q ? `${search.value.trim()} 뜻 알려줘` : '')}`;
  document.getElementById('glCount').textContent = q || level !== 'all'
    ? `${total}개 용어를 찾았습니다.`
    : `모두 ${total}개 용어 · 입문 ${TERMS.filter((t) => t.level === 'basic').length}개, 숙련 ${TERMS.filter((t) => t.level === 'pro').length}개`;
}

search.addEventListener('input', apply);
levelBtns.forEach((b) => b.addEventListener('click', () => {
  level = b.dataset.level;
  levelBtns.forEach((o) => o.setAttribute('aria-pressed', o === b));
  apply();
}));

// 주소 ?q=PER 로 들어오면 검색어를 미리 채움 (다른 화면에서 용어를 눌러 넘어올 때)
if (param('q')) search.value = param('q');
apply();

/* ---------- 분류 펼치기·접기 ---------- */
const narrow = () => cats.offsetWidth > 0 && getComputedStyle(cats).position !== 'sticky';   // 휴대폰 배치: 목차가 위쪽에 놓임(glossary.css)
const setGroup = (fold, open) => {
  fold.setAttribute('aria-expanded', open);
  document.getElementById(fold.getAttribute('aria-controls')).hidden = !open;
};
cats.querySelectorAll('.gl-fold').forEach((f) => f.addEventListener('click', () => {
  const open = f.getAttribute('aria-expanded') !== 'true';
  // 휴대폰: 단어 버튼이 분류 이름들 아래 한곳에 모이므로 한 번에 한 분류만 펼침
  if (open && narrow()) cats.querySelectorAll('.gl-fold').forEach((o) => o !== f && setGroup(o, false));
  setGroup(f, open);
}));

/* ---------- 단어 버튼: 누르면 그 용어 자리로 이동하고 잠깐 보라 바탕으로 표시 ---------- */
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
function goTerm(id) {
  const el = document.getElementById(`t-${id}`);
  if (el.hidden) {                                // 검색·난이도로 숨은 용어면 거르기를 풀고 이동
    search.value = '';
    level = 'all';
    levelBtns.forEach((o) => o.setAttribute('aria-pressed', o.dataset.level === 'all'));
    apply();
  }
  // 가까우면 부드럽게, 화면 1.5배보다 멀면 바로 이동 (만 px 넘게 미끄러지면 오래 걸리고 중간에 끊기기도 함. 도착 표시는 아래 .is-target)
  const far = Math.abs(el.getBoundingClientRect().top) > innerHeight * 1.5;
  el.scrollIntoView({ behavior: reduce.matches || far ? 'auto' : 'smooth', block: 'start' });   // 멈추는 높이는 scroll-margin-top(glossary.css)
  el.classList.remove('is-target');
  void el.offsetWidth;                            // 같은 용어를 다시 눌러도 표시가 다시 보이게
  el.classList.add('is-target');
  el.tabIndex = -1;
  el.focus({ preventScroll: true });              // 키보드·화면 읽기 프로그램도 이동한 용어에서 이어 읽음
}
cats.querySelectorAll('.gl-jump').forEach((b) => b.addEventListener('click', () => goTerm(b.dataset.id)));

/* ---------- 목차 표시: 지금 보고 있는 분류 이름과 용어 단어 버튼을 진하게 ---------- */
// 기준선 = 상단바 아래 140px. 그 선을 지난 마지막 용어가 '지금 보는 용어'
const entries = [...document.querySelectorAll('.gl-entry')];
let ticking = false;
function spy() {
  ticking = false;
  // 두 칸 배치라 같은 줄 두 용어는 높이가 같음 → 가장 아래 줄 가운데 왼쪽(먼저 나온) 용어를 고름
  let now, best = -Infinity;
  entries.forEach((e) => {
    const top = Math.round(e.getBoundingClientRect().top);
    if (!e.hidden && top <= 140 && top > best) { best = top; now = e; }
  });
  const sec = now?.closest('.gl-sec').id;
  cats.querySelectorAll('.gl-group').forEach((g) => g.querySelector('.gl-fold').toggleAttribute('aria-current', g.dataset.sec === sec));
  cats.querySelectorAll('.gl-jump').forEach((b) => b.toggleAttribute('aria-current', !!now && `t-${b.dataset.id}` === now.id));
}
addEventListener('scroll', () => {
  if (!ticking) { ticking = true; requestAnimationFrame(spy); }
}, { passive: true });
spy();
