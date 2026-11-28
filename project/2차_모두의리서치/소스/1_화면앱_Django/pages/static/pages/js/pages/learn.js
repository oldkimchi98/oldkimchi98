// 학습(참고서) 화면 전용 동작

const step = Math.min(Math.max(Number(param('step')) || 1, 1), 7);   // 1~7 사이로 보정
const lesson = DATA.lessons[step - 1];
const done = Store.get('done', []);
document.title = `${step}단계 ${lesson.title} | 모두의 리서치`;
document.body.dataset.title = '기초 학습';   // 상단 제목은 메뉴 이름과 같게(단계 이름은 본문 제목·왼쪽 단계 목록에 있음, 2026-10-30)

// 용어 사전 열림 상태를 단계 이동 사이에 유지: 열어 둔 채 다른 단계로 넘어가면 그 단계에서도 열린 채 시작
// - 이 탭 안에서만 기억(sessionStorage). 새 탭·다시 방문하면 기본값(닫힘)으로 시작
// - PC 폭(901px 이상)에서만 기억·적용. 휴대폰은 서랍이 본문을 덮으므로 layout.js가 늘 닫고 시작
// - layout.js가 DOMContentLoaded에 data-ai를 읽어 처음 상태를 정하므로, 그보다 먼저 data-ai를 바꿔 둠
const GLOSSARY_KEY = 'learnGlossaryOpen';
const wideNow = () => matchMedia('(min-width: 901px)').matches;
const appEl = document.querySelector('.app');
try {
  if (sessionStorage.getItem(GLOSSARY_KEY) === '1') appEl.dataset.ai = 'open';
} catch { /* 시크릿 창 등에서는 기억 생략 */ }
new MutationObserver(() => {
  if (!wideNow()) return;
  // 용어 사전을 열면 왼쪽 메뉴를 아이콘 줄로 접음(2026-10-30)
  // 메뉴(248px)와 사전(360px)이 함께 펼쳐지면 노트북 폭(1280~1600px)에서 글 칸이 720px → 400~500px로 줄어 줄바꿈이 크게 달라졌음
  // 접힌 메뉴는 마우스를 올리면 다시 펼쳐지고, 이때는 본문을 밀지 않고 위에 겹쳐 뜸(learn.css)
  if (!appEl.classList.contains('ai-closed')) document.getElementById('side')?.classList.remove('is-peek');
  try {
    sessionStorage.setItem(GLOSSARY_KEY, appEl.classList.contains('ai-closed') ? '0' : '1');
  } catch { /* 기억 생략 */ }
}).observe(appEl, { attributes: true, attributeFilter: ['class'] });


// 왼쪽 단계 목록
document.getElementById('toc').innerHTML = DATA.lessons.map((l) => `
  <a href="?step=${l.step}" class="${done.includes(l.step) ? 'ok' : ''}" ${l.step === step ? 'aria-current="step"' : ''}>
    <span class="d">${done.includes(l.step) ? '<i class="ti ti-check" aria-hidden="true"></i>' : ''}</span>${l.step}. ${l.title}</a>`).join('');

// 단계 목록 접기 버튼: 지금 단계를 보여 주고, 누르면 목록을 펼치거나 접는다 (버튼은 좁은 화면에서만 보임, learn.css)
const tocToggle = document.getElementById('tocToggle');
document.getElementById('tocNow').textContent = `${step}. ${lesson.title}`;
tocToggle.addEventListener('click', () => {
  const open = tocToggle.getAttribute('aria-expanded') !== 'true';
  tocToggle.setAttribute('aria-expanded', open);
  tocToggle.parentElement.classList.toggle('is-open', open);
});

// 본문: [용어] 표시를 누를 수 있는 버튼으로 바꾼다
// 본문 줄바꿈 \n은 휴대폰에서만 보이는 줄바꿈(<br class="m-br">)으로. PC에서는 숨겨져 앞의 띄어쓰기만 남음 (learn.css)
// 본문 줄바꿈 |는 글 칸이 넓을 때(PC 720px 칸)만 보이는 '뜻 단위' 줄바꿈(<br class="p-br">). 좁은 칸에서는 띄어쓰기만 남음
const withTerms = (text) => text
  // 용어 버튼과 바로 뒤 조사(은·는·이라고 …)는 한 묶음(.term-nw)으로: 좁은 화면에서 '상장 / 은'처럼 갈라지지 않게
  .replace(/\[(.+?)\]([^\s<|\[]*)/g, '<span class="term-nw"><button class="term" data-term="$1">$1</button>$2</span>')
  // {말}: 누르는 용어는 아니지만 강조할 말 (예: {국내 상장 ETF}). 용어와 같은 진보라 굵은 글씨
  .replace(/\{(.+?)\}/g, '<strong class="key-word">$1</strong>')
  .replace(/\n/g, ' <br class="m-br">')
  .replace(/\|/g, ' <br class="p-br">');
// 상세 설명 한 덩어리: 문장은 문단, list는 목록, table은 표(좁은 화면은 옆으로 밀기)
const block = (b) => {
  if (typeof b === 'string') return `<p>${withTerms(b)}</p>`;
  if (b.list) return `<ul>${b.list.map((li) => `<li>${withTerms(li)}</li>`).join('')}</ul>`;
  if (b.table) return `<div class="more-table"><table>
    <thead><tr>${b.table.head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>
    <tbody>${b.table.rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
  return '';
};
// 상세 설명: 처음엔 접혀 있고, 버튼을 누르면 펼쳐짐 (details/summary라 키보드·화면 읽기 프로그램도 그대로 동작)
const more = lesson.detail ? `<details class="more">
  <summary><span class="more-open">상세 설명 보기</span><span class="more-close">상세 설명 접기</span><i class="ti ti-chevron-down" aria-hidden="true"></i></summary>
  <div class="more-body">${lesson.detail.map((s) => `<section><h3>${s.h}</h3>${s.blocks.map(block).join('')}</section>`).join('')}
  ${lesson.notice ? `<p class="more-notice">${lesson.notice}</p>` : ''}</div></details>` : '';
// 그림 두 군데 (lesson-art.js): 작성자 줄 아래 가로로 긴 배너 1개 + 본문 문단 사이 그림 자리 1개
// 그림이 아직 없으면 테두리로 같은 크기의 자리만 표시한다. 그림을 넣을 때 slot()을 <img>로 바꾼다
const art = window.LESSON_ART?.[step];
const slot = (cls) => `<div class="art-slot ${cls}" aria-hidden="true"></div>`;
// 배너 그림이 있으면 PC용·휴대폰용 2장을 넣고 learn.css가 본문 칸 폭에 맞는 1장만 보여 줌
// (배치는 화면 폭이 아니라 본문 칸 폭으로 정해져 <picture>를 못 씀. 숨긴 그림은 loading="lazy"라 받지 않음)
// width·height는 파일 크기: 그림을 받기 전에도 비율만큼 자리를 잡아 화면이 출렁이지 않게
const PIC_SIZE = { w1440: [1400, 321], w375: [840, 376] };
const bannerPics = (p) => `<div class="banner" role="img" aria-label="${p.alt}">${Object.keys(PIC_SIZE).map((k) =>
  `<img class="banner-pic banner-pic-${k}" src="${p[k]}" alt="" width="${PIC_SIZE[k][0]}" height="${PIC_SIZE[k][1]}" loading="lazy" decoding="async">`).join('')}</div>`;
const banner = art?.banner ? bannerPics(art.banner) :art ? `<div class="banner">${slot('banner-slot')}</div>` : '';
// 본문 사이 그림: 그림이 있으면 배너와 같은 방식으로 PC용(720)·휴대폰용(375) 2장을 넣고 1장만 보임
const FIG_SIZE = { w720: [1440, 480], w375: [880, 550] };
const figPics = (p) => `<div class="fig" role="img" aria-label="${p.alt}">${Object.keys(FIG_SIZE).map((k) =>
  `<img class="fig-pic fig-pic-${k}" src="${p[k]}" alt="" width="${FIG_SIZE[k][0]}" height="${FIG_SIZE[k][1]}" loading="lazy" decoding="async">`).join('')}</div>`;
const figure = (i) => (art?.mid && art.mid.after === i ? (art.mid.pics ? figPics(art.mid.pics) : slot('fig-slot')) : '');

// 이전/다음 단계 버튼: 1단계에는 이전이 없고, 7단계에서는 "학습 마치기"
const prev = step > 1 ? `<a class="btn" href="?step=${step - 1}"><i class="ti ti-arrow-left" aria-hidden="true"></i>${step - 1}단계로</a>` : '<span></span>';
const nextLabel = step < 7 ? `완료하고 ${step + 1}단계로` : '완료하고 홈으로';
const nav = `<div class="steps-nav">${prev}<button class="btn btn-v" id="doneBtn">${nextLabel}<i class="ti ti-arrow-right" aria-hidden="true"></i></button></div>`;

// 문단 끝 짧은 줄 막기 (2026-10-30)
// 본문을 뜻 덩어리(| 사이)마다 .tail-seg로 감싸고, 끝 낱말 2·3·4개를 겹겹이 묶어 둠(.k2 ⊂ .k3 ⊂ .k4)
// 처음엔 끝 2개만 붙여 두고(낱말 하나만 다음 줄로 넘어가지 않게), 화면에서 끝 줄이 글 칸의 1/3보다 짧으면
// fitTails()가 3개, 4개까지 붙여 앞 줄의 낱말을 끝 줄로 끌어내림 → 화면 폭이 달라도 '것을 말합니다.'만 남는 줄이 생기지 않음
// 낱말 = 보통 띄어쓰기(' ')로 나눈 덩어리. [투자 원칙]은·{국내 상장 ETF}처럼 괄호 안 띄어쓰기는 한 낱말로,
// 붙여 쓸 자리에 넣은 줄바꿈 없는 띄어쓰기( , 예: '주식을 사고팔')도 한 낱말로 봄
const words = (s) => s.match(/\[[^\]]*\][^ ]*|\{[^}]*\}[^ ]*|[^ ]+/g) || [];
const glueTail = (seg) => {
  const w = words(seg);
  if (w.length < 4) return `<span class="tail-seg" data-glue="2">${w.join(' ')}</span>`;
  const t = w.slice(-4);
  return `<span class="tail-seg" data-glue="2">${w.slice(0, -4).join(' ')} <span class="k4">${t[0]} <span class="k3">${t[1]} <span class="k2">${t[2]} ${t[3]}</span></span></span></span>`;
};
const paragraph = (t) => withTerms(t.split('|').map(glueTail).join('|'));

// 본문 배치: 배너(카드 폭 전체) 아래에 읽기 칸(.art-flow) 하나 ('한눈에 보기'는 2026-10-30 전 페이지에서 뺌)
const body = lesson.body
  ? `<div class="art-flow">${lesson.body.map((t, i) => `<p class="t" data-keep-lines>${paragraph(t)}</p>${figure(i)}`).join('')}${more}${nav}</div>`
  : `<div class="empty"><i class="ti ti-notes" style="font-size:28px" aria-hidden="true"></i><p style="margin-top:8px">(임시) 이 단계의 본문은 팀에서 작성할 예정입니다.<br>지금은 3단계에 예시 본문이 들어 있어요.</p></div>${nav}`;

document.getElementById('art').innerHTML = `
  <span class="chip">${step}단계</span> <span class="chip" style="background:var(--bg);color:var(--body)">읽는 시간 ${lesson.min}분</span>
  <h2>${lesson.headline || lesson.title}</h2>
  <p class="by">작성 모두의 리서치 팀 · 근거 문서는 RAG 검색에도 쓰입니다 <span class="temp">임시</span></p>
  ${banner}${body}`;

// 끝 줄 길이 맞추기: 뜻 덩어리마다 끝 줄이 글 칸의 1/3보다 짧으면 끝 낱말을 3개, 4개까지 붙임
// 붙인 묶음이 글 칸의 90%를 넘으면(아주 좁은 화면) 넘치지 않게 한 단계 되돌림. 글 칸 폭이 바뀔 때마다 다시 맞춤
const MIN_TAIL = 1 / 3;
function fitTails() {
  document.querySelectorAll('.art p.t .tail-seg').forEach((seg) => {
    const col = seg.parentElement.getBoundingClientRect();
    const tailRatio = () => {
      const r = seg.getClientRects();
      return r.length < 2 ? 1 : (r[r.length - 1].right - col.left) / col.width;
    };
    seg.dataset.glue = 2;
    for (const k of [3, 4]) {
      if (tailRatio() >= MIN_TAIL || !seg.querySelector(`.k${k}`)) break;
      seg.dataset.glue = k;
      if (seg.querySelector(`.k${k}`).getBoundingClientRect().width > col.width * 0.9) { seg.dataset.glue = k - 1; break; }
    }
  });
}
const flow = document.querySelector('.art-flow');
if (flow) {
  let frame;
  new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fitTails); }).observe(flow);
  document.fonts?.ready.then(fitTails);   // 글꼴이 늦게 들어오면 글자 폭이 바뀌므로 한 번 더
}

// 완료 버튼: 진도 저장 → 다음 단계(마지막이면 홈)로
document.getElementById('doneBtn').addEventListener('click', () => {
  if (!done.includes(step)) Store.set('done', [...done, step]);
  if (step < 7) location.href = `?step=${step + 1}`;
  else celebrate();
});

// 7단계까지 마치면: '모든 학습을 마쳤어요' 축하 화면을 잠시 보여 준 뒤 홈(입문자 홈/숙련자 홈)으로 이동 (2026-10-30)
// 한 번뿐인 순간이라 움직임(종이 조각·체크 표시)을 넣음. 모양·움직임은 learn.css의 '학습 완료 축하'
// 화면 읽기 프로그램은 role="status"로 문구를 읽고, 기다리지 않으려면 '○○ 홈으로 가기'를 바로 눌러도 됨
function celebrate() {
  const homeName = getLevel() === 'expert' ? '숙련자 홈' : '입문자 홈';   // 왼쪽 메뉴 이름과 같게
  const COLORS = ['var(--violet)', 'var(--amber)', '#F2A5C8', '#EE8FA8', '#9DB8F2'];
  const bits = [...Array(18)].map((_, i) => {
    const angle = (i / 18) * Math.PI * 2;                 // 가운데에서 사방으로 고르게 퍼짐
    const dist = 140 + (i % 3) * 40;
    return `<i style="--x:${Math.round(Math.cos(angle) * dist)}px;--y:${Math.round(Math.sin(angle) * dist)}px;--r:${i * 47}deg;--d:${(i % 6) * 30}ms;background:${COLORS[i % COLORS.length]}"></i>`;
  }).join('');
  document.body.insertAdjacentHTML('beforeend', `
    <div class="finish" role="status">
      <div class="finish-wrap">
      <span class="finish-burst" aria-hidden="true">${bits}</span>
      <div class="finish-card">
        <span class="finish-check" aria-hidden="true"><i class="ti ti-check"></i></span>
        <h2>모든 학습을 마쳤어요</h2>
        <p>ETF 입문 7단계를 끝냈습니다.<br>잠시 뒤 ${homeName}으로 이동합니다.</p>
        <a class="btn btn-v" href="${homeUrl()}">${homeName}으로 가기<i class="ti ti-arrow-right" aria-hidden="true"></i></a>
      </div>
      </div>
    </div>`);
  document.querySelector('.finish .btn').focus({ preventScroll: true });
  setTimeout(() => (location.href = homeUrl()), 2600);
}

/* ---------- 오른쪽 용어 사전 패널 (용어·그림은 glossary.js) ---------- */
const ai = document.getElementById('ai');
const pin = document.getElementById('gPin');
const G = window.GLOSSARY;

// 펼친 용어의 덧붙임: 계산식·비유·주의 (있는 것만)
const extra = (t) => `<div class="g-extra">
  ${t.formula ? `<p class="g-formula"><i class="ti ti-math-function" aria-hidden="true"></i><span>${t.formula}</span></p>` : ''}
  ${t.note ? `<p class="g-note"><i class="ti ti-bulb" aria-hidden="true"></i><span>${t.note}</span></p>` : ''}
  ${t.warn ? `<p class="g-warn"><i class="ti ti-alert-triangle" aria-hidden="true"></i><span>${t.warn}</span></p>` : ''}</div>`;

// 용어 바로가기: 분류별 용어 버튼. 휴대폰은 위에 붙은 한 줄(옆으로 밀기), PC는 같은 크기 칸의 목차 (learn.css)
// 버튼에는 괄호 속 한글 풀이를 뺀 짧은 이름(PER, 캔들)만 쓰고, 전체 이름은 aria-label·title로 남김
const shortName = (s) => s.replace(/\(.+\)$/, '');
// 분류 이름 = 접기 버튼: 누르면 그 분류의 키워드 버튼들이 숨었다 보였다 함 (처음에는 모두 접힌 채 시작, 2026-10-30)
document.getElementById('gIndex').innerHTML = G.cats.map((c, i) => `
  <div class="g-group" id="gg-${i}"><button type="button" class="g-group-name g-fold" aria-expanded="false" aria-controls="gg-${i}">
    ${c}<i class="ti ti-chevron-down" aria-hidden="true"></i></button>
  ${G.terms.filter((t) => t.cat === c).map((t) => `<button type="button" class="g-jump" data-id="${t.id}" hidden
    ${shortName(t.term) !== t.term ? `aria-label="${t.term}" title="${t.term}"` : ''}>${shortName(t.term)}</button>`).join('')}</div>`).join('');
const setGroup = (b, open) => {
  b.setAttribute('aria-expanded', open);
  b.parentElement.querySelectorAll('.g-jump').forEach((j) => (j.hidden = !open));
};
document.querySelectorAll('.g-group-name').forEach((b) => b.addEventListener('click', () => {
  const open = b.getAttribute('aria-expanded') !== 'true';
  // 휴대폰: 용어 버튼이 분류 이름들 아래 한곳에 모이므로, 한 번에 한 분류만 펼침 (다른 분류는 접음)
  if (open && !wideNow()) document.querySelectorAll('.g-group-name').forEach((o) => o !== b && setGroup(o, false));
  setGroup(b, open);
}));

// 형광펜: 펼친 설명(쉬운 뜻)에서 뜻을 말해 주는 핵심 구절(glossary.js의 mark)만 <mark>로 칠함 (2026-10-30)
// 용어 이름과 같은 낱말을 자동으로 칠하던 방식은 뺌: 이름이 설명에 다시 나온다고 칠하면 무엇이 중요한지 알려 주지 못함
const highlight = (text, words = []) => {
  if (!words.length) return text;
  const re = new RegExp([...words].sort((a, b) => b.length - a.length)   // 긴 구절 먼저
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  return text.replace(re, '<mark class="g-mark">$&</mark>');
};

// 용어 목록: 분류별 한 줄 목록(작은 그림 + 이름 + 첫 문장). 누르면 그 자리에서 큰 그림과 설명이 펼쳐짐
const firstLine = (s) => s.split('. ')[0].replace(/\.?$/, '.');
document.getElementById('gList').innerHTML = G.cats.map((c) => {
  const list = G.terms.filter((t) => t.cat === c);
  const i = G.cats.indexOf(c);
  // 분류 이름 = 접기 버튼: 누르면 그 분류의 그림 항목들이 숨었다 보였다 함 (처음에는 모두 보임)
  return `<section class="g-sec"><h3 class="g-sec-name"><button type="button" class="g-sec-btn" aria-expanded="true" aria-controls="s-${i}">
    ${c} <span>${list.length}</span><i class="ti ti-chevron-down" aria-hidden="true"></i></button></h3>
    <div class="g-sec-body" id="s-${i}">${list.map((t) => `
    <div class="g-row" id="g-${t.id}" data-find="${(t.term + ' ' + t.en + ' ' + t.easy).toLowerCase()}">
      <button type="button" class="g-row-btn" aria-expanded="false" aria-controls="o-${t.id}">
        <span class="g-thumb" aria-hidden="true"><img class="g-art" src="${t.art.src}" alt="" width="320" height="200" loading="lazy"></span>
        <span class="g-row-text"><span class="g-term">${t.term}</span><span class="g-one" data-keep-lines>${firstLine(t.easy)}</span></span>
        <i class="ti ti-chevron-down" aria-hidden="true"></i></button>
      <div class="g-open" id="o-${t.id}" hidden><p class="g-open-name">${t.term}</p><img class="g-art" src="${t.art.src}" alt="${t.art.alt}" width="320" height="200" loading="lazy"><p class="g-en">${t.en}</p><p class="g-easy">${highlight(t.easy, t.mark)}</p>${extra(t)}</div>
    </div>`).join('')}</div></section>`;
}).join('') + '<p class="g-empty" id="gEmpty" hidden>찾는 용어가 없습니다.</p>';

// 줄 하나 펼치기(true)/접기(false)
const setRow = (row, open) => {
  row.querySelector('.g-row-btn').setAttribute('aria-expanded', open);
  row.querySelector('.g-open').hidden = !open;
};
document.querySelectorAll('.g-row-btn').forEach((b) => b.addEventListener('click', () =>
  setRow(b.parentElement, b.getAttribute('aria-expanded') !== 'true')));

// 분류 하나 보이기(true)/숨기기(false)
const setSec = (sec, open) => {
  sec.querySelector('.g-sec-btn').setAttribute('aria-expanded', open);
  sec.querySelector('.g-sec-body').hidden = !open;
};
document.querySelectorAll('.g-sec-btn').forEach((b) => b.addEventListener('click', () =>
  setSec(b.closest('.g-sec'), b.getAttribute('aria-expanded') !== 'true')));

// 검색: 이름·영어·뜻에 글자가 들어 있는 용어만 남김
const gList = document.getElementById('gList');
const search = document.getElementById('gSearch');
const filter = (q) => {
  q = q.trim().toLowerCase();
  document.querySelectorAll('.g-row').forEach((r) => (r.hidden = !!q && !r.dataset.find.includes(q)));
  document.querySelectorAll('.g-sec').forEach((s) => {
    s.hidden = !s.querySelector('.g-row:not([hidden])');
    if (q) setSec(s, true);   // 검색 결과는 숨겨 둔 분류 안에 있어도 보이게
  });
  document.getElementById('gEmpty').hidden = !!document.querySelector('.g-row:not([hidden])');
  gList.classList.toggle('is-searching', !!q);   // 휴대폰: 검색 중에는 '한 용어만 보기' 대신 찾은 목록을 보여 줌
};
search.addEventListener('input', () => filter(search.value));

// 패널 안에서만 스크롤 (페이지 전체는 움직이지 않게). 위에 붙은 머리글(+ 휴대폰은 바로가기 줄) 높이만큼 비켜 줌
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const scrollPanel = (top) => ai.scrollTo({ top, behavior: reduce.matches ? 'auto' : 'smooth' });
const bar = document.querySelector('.g-bar');
const stickyGap = () => document.querySelector('.ai-head').offsetHeight
  + (getComputedStyle(bar).position === 'sticky' ? bar.offsetHeight : 0) + 12;

// 용어 버튼을 누르면: (검색 중이면 검색을 지우고) 그 용어를 펼친 뒤 그 자리로 이동, 잠깐 테두리로 표시
// 휴대폰: 아래 목록 전체를 늘어놓지 않고, 고른 용어 하나의 그림·설명만 보여 줌(.is-solo, learn.css) (2026-10-30)
//         처음에는 아무 용어도 고르지 않았으므로 바로가기 아래가 비어 있음
function goTerm(id) {
  const row = document.getElementById(`g-${id}`);
  if (row.hidden || search.value) { search.value = ''; filter(''); }
  document.querySelectorAll('.g-row.is-solo').forEach((r) => r !== row && r.classList.remove('is-solo'));
  row.classList.add('is-solo');
  setSec(row.closest('.g-sec'), true);   // 숨겨 둔 분류의 용어면 그 분류를 먼저 보이게
  setRow(row, true);
  scrollPanel(row.getBoundingClientRect().top - ai.getBoundingClientRect().top + ai.scrollTop - stickyGap());
  row.classList.remove('is-target');
  void row.offsetWidth;                  // 같은 용어를 다시 눌러도 표시가 다시 보이게
  row.classList.add('is-target');
  row.querySelector('.g-row-btn').focus({ preventScroll: true });   // 키보드·화면 읽기 프로그램도 이동한 용어에서 이어감
}
document.querySelectorAll('.g-jump').forEach((b) => b.addEventListener('click', () => goTerm(b.dataset.id)));
document.getElementById('gTop').addEventListener('click', () => scrollPanel(0));

// 스크롤 위치에 맞춰 지금 보고 있는 용어 버튼을 표시. 휴대폰 한 줄에서는 그 버튼이 보이게 옆으로 밀어 줌
const cards = [...document.querySelectorAll('.g-row')];
let ticking = false;
ai.addEventListener('scroll', () => {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    const line = ai.getBoundingClientRect().top + stickyGap() + 40;
    const now = cards.filter((c) => c.offsetParent && c.getBoundingClientRect().top <= line).pop();   // 숨긴 분류 안의 용어는 빼고
    ai.classList.toggle('g-scrolled', ai.scrollTop > document.getElementById('gIndex').offsetTop + 40);
    document.querySelectorAll('.g-jump').forEach((b) => {
      const on = now && b.dataset.id === now.id.slice(2);
      b.toggleAttribute('aria-current', !!on);
      if (on) {
        const row = document.getElementById('gIndex');
        if (row.scrollWidth > row.clientWidth) row.scrollTo({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: reduce.matches ? 'auto' : 'smooth' });   // 가운데로
      }
    });
  });
});

// 본문 밑줄 용어: 패널 맨 위에 그 용어 풀이를 고정해서 보여 줌 (패널이 닫혀 있으면 연다)
document.querySelectorAll('.term').forEach((b) => b.addEventListener('click', () => {
  const t = DATA.terms[b.dataset.term];
  pin.innerHTML = `<div class="g-pin-head"><span class="chip chip-ai">본문 용어</span>
    <button class="icon-btn" type="button" id="gPinX" aria-label="본문 용어 풀이 닫기"><i class="ti ti-x" aria-hidden="true"></i></button></div>
    <h3 class="g-term">${b.dataset.term}</h3><p class="g-en">${t.en}</p><p class="g-easy">${highlight(t.easy, t.mark)}</p>
    <div class="g-extra"><p class="g-note"><i class="ti ti-bulb" aria-hidden="true"></i><span>${t.example}</span></p></div>
    <a class="btn" href="${URLS.chat}?q=${encodeURIComponent(b.dataset.term + ' 더 자세히 알려줘')}">AI에게 더 물어보기</a>`;
  document.getElementById('gPinX').addEventListener('click', () => (pin.innerHTML = ''));
  setAi(true);
  scrollPanel(0);
}));
