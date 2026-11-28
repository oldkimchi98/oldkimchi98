// 공통 화면 틀: 왼쪽 메뉴·상단바·AI 패널 그리기와 접기/열기, 로고

/* ---------- 1. 왼쪽 메뉴 항목: key는 각 페이지 body의 data-page 값과 짝을 이룬다 ---------- */
const MENU = [
  // 홈 메뉴 이름은 모드에 따라: 입문자 홈 / 숙련자 홈 (각 홈 화면의 상단 제목과 같게, 2026-10-30)
  { key: 'home', icon: 'ti-layout-dashboard', label: getLevel() === 'expert' ? '숙련자 홈' : '입문자 홈', href: homeUrl },
  { key: 'stock', icon: 'ti-chart-candle', label: '종목·ETF', href: () => URLS.stock },
  { key: 'learn', icon: 'ti-book-2', label: '기초 학습', href: () => URLS.learn },
  { key: 'glossary', icon: 'ti-vocabulary', label: '용어 사전', href: () => URLS.glossary },   // 기초 학습 바로 아래: 학습 패널 용어 + 숙련자 용어를 한 화면에서 찾아봄
  { key: 'strategy', icon: 'ti-target-arrow', label: '투자 전략', href: () => URLS.strategy },
  { key: 'review', icon: 'ti-file-check', label: '보고서 평가', href: () => URLS.review },
  { key: 'chat', icon: 'ti-message-chatbot', label: 'AI에게 질문', href: () => URLS.chat },
  // 근거 리서치: 실제 엔진(모두의리서치 v0.36)에 붙은 화면. 질문 카드 → 답 카드 → 근거 확인서 (2026-11-10)
  { key: 'research', icon: 'ti-file-search', label: '근거 리서치', href: () => URLS.research },
  { key: 'expert', icon: 'ti-columns', label: '전문가 모드', href: () => URLS.expert_mode },  // B+ 전문가 모드
].filter((m) => !(m.key === 'home' && getLevel() === 'expert') && m.key !== 'chat');  // 시연: 숙련자 홈 숨김 (PM 2026-11-13) · 시연: AI에게 질문 숨김 (PM 2026-11-15)

/* ---------- 1-1. v0.39.48 새 메뉴 (정보구조 IA, PM 2026-11-19 시안 승인 · 시안: static/pages/ia-preview.html) ----------
   하는 일 7가지를 4묶음으로. 메뉴마다 탭(같은 일의 여러 화면). 옛 메뉴는 위 MENU 그대로 남겨 두고 스위치로 바꿈
   (base.html이 html[data-menu]를 정함 · 왼쪽 메뉴 아래 「옛 메뉴로 보기」/「새 메뉴로 보기」 · 주소 ?menu=old|new) */
const NEW_MENU = document.documentElement.dataset.menu !== 'old';
const RS = (h) => () => `${URLS.research}${h}`;
const MENU2 = [
  { key: 'start', grp: '시작하기', icon: 'ti-sparkles', label: '무엇부터 하지?', q: '궁금한 것을 고르면 바로 가요', tabs: [['질문 지도', () => URLS.start]] },
  { key: 'today', icon: 'ti-layout-dashboard', label: '오늘의 시장·학습 진도', q: '오늘 시장과 내 진도', tabs: [['오늘의 시장·학습 진도', () => URLS.home_beginner]] },
  { key: 'learn', icon: 'ti-school', label: '배우기', q: '아직 잘 몰라요', tabs: [['기초 학습', () => URLS.learn], ['용어 사전', () => URLS.glossary], ['배우는 길', RS('#/learn')], ['작동 원리', RS('#/how')], ['계산해 보기', () => URLS.strategy]] },
  { key: 'company', grp: '찾아보기', icon: 'ti-file-search', label: '회사 찾아보기', q: '이 회사 숫자가 궁금해요', tabs: [['질문하기', RS('#/')], ['여러 회사 한꺼번에', RS('#/batch')]] },
  { key: 'broker', icon: 'ti-chart-candle', label: '증권사 추정', q: '증권사들은 어떻게 보나?', tabs: [['컨센서스', RS('#/consensus')], ['증권사 채점', () => URLS.review]] },
  { key: 'mine', grp: '내 것', icon: 'ti-target-arrow', label: '내 기록·알림', q: '내 예상은? 무슨 일 생기면?', tabs: [['내 예상 채점', RS('#/journal')], ['관심회사 새 소식', RS('#/watch')], ['최근 본 답', RS('#/recent')]] },
  { key: 'expert', grp: '더 깊이', icon: 'ti-columns', label: '전문가 모드', q: '단계를 직접 짜고 싶어요', tabs: [['전문가 모드', () => URLS.expert_mode]] },
];
// 지금 화면 → [메뉴 key, 탭 번호]. 근거 리서치는 주소 # 뒤로 나눔(답·진행·검산 화면은 「회사 찾아보기」)
function navNow() {
  const page = document.body.dataset.page;
  if (page === 'research') {
    const h = (location.hash || '#/').split('?')[0];
    return { '#/learn': ['learn', 2], '#/how': ['learn', 3], '#/batch': ['company', 1], '#/consensus': ['broker', 0],
      '#/journal': ['mine', 0], '#/watch': ['mine', 1], '#/recent': ['mine', 2] }[h] || ['company', 0];
  }
  return { start: ['start', 0], home: ['today', 0], learn: ['learn', 0], glossary: ['learn', 1], strategy: ['learn', 4], review: ['broker', 1], expert: ['expert', 0] }[page] || [null, 0];
}
// 새 메뉴: 왼쪽 메뉴의 지금 칸 · 상단 제목 · 탭 줄을 지금 주소에 맞춤 (근거 리서치는 # 바뀔 때마다 다시)
function paintNav() {
  const [key, t] = navNow();
  const m = MENU2.find((x) => x.key === key);
  document.querySelectorAll('#side .menu-list .menu').forEach((a) => {
    const on = a.dataset.key === key;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const h1 = $('#top .top-title h1');
  if (h1 && m) h1.innerHTML = `<i class="ti ${m.icon}" aria-hidden="true"></i>${m.label}<small class="top-q">${m.q}</small>`;
  $('#side .menu-list')?._home?.();
  const bar = $('#navTabs');
  if (bar) {
    bar.hidden = !m || m.tabs.length < 2;
    bar.innerHTML = m ? m.tabs.map(([n, href], i) => `<a class="nav-tab" href="${href()}" ${i === t ? 'aria-current="page"' : ''}>${n}</a>`).join('') : '';
  }
  // 첫 화면 「이어서 하기」가 돌아올 곳 (무엇부터 하지?는 빼고)
  if (m && key !== 'start') { try { localStorage.setItem('navLast', JSON.stringify(location.pathname + location.hash)); } catch (e) { /* 시크릿 창 */ } }
}
// 새 메뉴: 왼쪽 메뉴 너비를 끌어서 조절 (200~400px · 두 번 누르면 처음대로 · ←→ 키) — PC에서 메뉴가 펼쳐져 있을 때만 보임
function bindSideResize() {
  const app = $('.app'), side = $('#side'), rz = $('#sideRz');
  if (!rz) return;
  const MIN = 200, MAX = 400, DEF = 264;
  const set = (v) => { v = Math.max(MIN, Math.min(MAX, Math.round(v))); app.style.setProperty('--side-w', `${v}px`); Store.set('sideW', v); };
  const saved = Store.get('sideW', null); if (saved) set(saved);
  rz.addEventListener('pointerdown', (e) => { e.preventDefault(); rz.setPointerCapture(e.pointerId); document.body.classList.add('side-dragging'); });
  rz.addEventListener('pointermove', (e) => { if (document.body.classList.contains('side-dragging')) set(e.clientX - side.getBoundingClientRect().left); });
  const end = () => document.body.classList.remove('side-dragging');
  rz.addEventListener('pointerup', end); rz.addEventListener('pointercancel', end);
  rz.addEventListener('dblclick', () => set(DEF));
  rz.addEventListener('keydown', (e) => { const w = side.getBoundingClientRect().width;
    if (e.key === 'ArrowLeft') set(w - 16); else if (e.key === 'ArrowRight') set(w + 16); else if (e.key === 'Home') set(DEF); });
}

/* ---------- 2. 앱 화면 틀 그리기 (랜딩·온보딩 화면에서는 .app이 없어 건너뜀) ---------- */
function renderLayout() {
  const app = $('.app');
  if (!app) return;
  const { page, title } = document.body.dataset;
  const pageIcon = MENU.find((m) => m.key === page)?.icon;   // 제목 왼쪽 아이콘 = 왼쪽 메뉴에서 이 화면의 아이콘
  const hasAi = !!$('#ai');
  // 오른쪽 패널 이름: 기본은 'AI 패널'. 학습처럼 AI가 아닌 패널은 #ai의 data-btn·data-short·data-icon으로 바꿈 (learn.html)
  const aiData = $('#ai')?.dataset || {};
  const aiShort = aiData.short || 'AI';
  // 노란 점·AI 배지는 'AI가 만든 내용' 표시라, AI가 아닌 패널(data-icon 있음)에서는 아이콘으로 바꾸고 점은 뺌
  const aiBadge = aiData.icon ? `<i class="ti ${aiData.icon}" aria-hidden="true"></i>` : 'AI';
  const isExpert = getLevel() === 'expert';

  // 2-0. 키보드 사용자가 메뉴를 건너뛰고 본문으로 바로 가는 링크 (Tab을 처음 누르면 나타남)
  const main = $('main');
  main.id = 'main';
  main.tabIndex = -1;
  document.body.insertAdjacentHTML('afterbegin', '<a class="skip-link" href="#main">본문으로 건너뛰기</a>');

  // 2-1. 왼쪽 메뉴 (v0.39.48: 새 메뉴면 묶음·한 줄 설명·안내 상자 · 옛 메뉴면 예전 그대로 + 「새 메뉴로 보기」)
  if (NEW_MENU) {
    $('#side').innerHTML = `
    <a class="logo" href="${URLS.index}" aria-label="모두의 리서치 처음 화면">${logoImg(IMG.logoReversed)}</a>
    <nav class="menu-list menu2" aria-label="주요 메뉴">
      ${MENU2.map((m) => `${m.grp ? `<p class="menu-grp hide-closed">${m.grp}</p>` : ''}
        <a class="menu" data-key="${m.key}" href="${m.tabs[0][1]()}" title="${m.label} — ${m.q}" data-magnetic="x">
          <i class="ti ${m.icon}" aria-hidden="true"></i><span class="hide-closed menu-t">${m.label}<small>${m.q}</small></span>
        </a>`).join('')}
    </nav>
    <div class="side-sp" aria-hidden="true"></div>
    <div class="side-tip hide-closed">🔒 <b>연구용 화면</b>이에요. 모든 숫자에 공시 원문 근거가 붙고, 투자 권유가 아니에요.</div>
    <a class="menu menu-sm" href="${URLS.level}" title="모드 선택" data-magnetic="x"><i class="ti ti-refresh" aria-hidden="true"></i><span class="hide-closed">모드 선택</span></a>
    <a class="menu menu-sm" href="?menu=old" title="예전 메뉴로 바꿔 보기 (언제든 다시 새 메뉴로)" data-magnetic="x"><i class="ti ti-columns" aria-hidden="true"></i><span class="hide-closed">옛 메뉴로 보기</span></a>
    <div class="side-rz hide-closed" id="sideRz" role="separator" aria-orientation="vertical" tabindex="0" aria-label="왼쪽 메뉴 너비 조절 (끌거나 ←→ 키, 두 번 누르면 처음대로)" title="끌어서 너비 조절 · 두 번 누르면 처음대로"></div>`;
  } else $('#side').innerHTML = `
    <a class="logo" href="${URLS.index}" aria-label="모두의 리서치 처음 화면">${logoImg(IMG.logoReversed)}</a>
    <nav class="menu-list" aria-label="주요 메뉴">
      ${MENU.map((m) => `
        <a class="menu ${m.key === page ? 'on' : ''}" href="${m.href()}" ${m.key === page ? 'aria-current="page"' : ''} title="${m.label}" data-magnetic="x">
          <i class="ti ${m.icon}" aria-hidden="true"></i><span class="hide-closed">${m.label}</span>
        </a>`).join('')}
    </nav>
    <a class="menu menu-sm menu-new" href="?menu=new" title="새 메뉴(하는 일 7가지)로 바꾸기" data-magnetic="x"><i class="ti ti-sparkles" aria-hidden="true"></i><span class="hide-closed">새 메뉴로 보기</span></a>
    ${['research', 'expert'].includes(page) ? '' : '<p class="side-note hide-closed">화면의 수치는 임시 데이터입니다.</p>'}  <!-- 시연: 작은 흠 정리 — 실제 엔진 화면에서는 숨김 -->
    <a class="menu" href="${URLS.level}" title="모드 선택" data-magnetic="x"><i class="ti ti-refresh" aria-hidden="true"></i><span class="hide-closed">모드 선택</span></a>`;
  if (NEW_MENU) paintNav();   // 지금 칸 표시를 먼저 정해야 아래 미끄러지는 표시가 그 자리에서 시작
  addGlide($('.menu-list'), '.menu', 'menu-glow');

  // 2-1-1. PC: 메뉴 접기·펼치기 버튼이 없음. 모든 화면이 메뉴를 펼친 채 시작하고, 마우스가 메뉴에 들어왔다 나가면 접힘(peekSide)
  //        휴대폰: 메뉴가 화면 밖 서랍이라 마우스 올리기가 없음 → 상단바의 메뉴 버튼(#sideBtnTop)으로 엶

  // 2-2. 상단바: (휴대폰 전용) 메뉴 열기 버튼 / 제목 / 검색 / 현재 모드 / AI 패널 버튼
  $('#top').innerHTML = `
    <button class="icon-btn side-toggle-top" id="sideBtnTop" type="button" aria-controls="side" aria-label="왼쪽 메뉴 펼치기">
      <i class="ti ti-menu-2" aria-hidden="true"></i></button>
    <div class="top-title"><h1>${pageIcon ? `<i class="ti ${pageIcon}" aria-hidden="true"></i>` : ''}${title}</h1></div>
    <form class="search" action="${URLS.chat}" role="search">
      <i class="ti ti-search" aria-hidden="true"></i>
      <input name="q" placeholder="회사 이름이나 궁금한 것을 근거로 찾기" aria-label="근거 리서치에서 찾기" autocomplete="off"
        role="combobox" aria-expanded="false" aria-controls="searchSug" aria-autocomplete="list">
      <ul class="search-sug" id="searchSug" role="listbox" hidden></ul>
    </form>
    <a class="mode ${isExpert ? 'dark' : ''}" href="${URLS.level}" title="눌러서 모드 바꾸기" aria-label="${isExpert ? '숙련자 모드' : '입문자 모드'}, 눌러서 모드 바꾸기">
      <i class="ti ${isExpert ? 'ti-chart-candle' : 'ti-school'}" aria-hidden="true"></i>${isExpert ? '숙련자 모드' : '입문자 모드'}</a>
    ${hasAi ? `<button class="ai-btn" id="aiBtn" aria-controls="ai">${aiData.icon ? '' : '<span class="dot" aria-hidden="true"></span>'}<span class="label"></span><span class="label-short" aria-hidden="true">${aiShort}</span></button>` : ''}`;

  if (NEW_MENU) {
    $('#top').insertAdjacentHTML('afterend', '<nav class="nav-tabs" id="navTabs" aria-label="이 메뉴의 화면" hidden></nav>');
    paintNav();
    if (page === 'research') window.addEventListener('hashchange', paintNav);
    bindSideResize();
  }
  bindTopSearch();   // v0.44 입력하는 동안 회사 후보를 바로 보여 줌 (실행은 사람이 고를 때만)

  // 2-3. AI 패널 머리글 + 닫혔을 때 보이는 세로 탭
  if (hasAi) {
    const ai = $('#ai');
    ai.insertAdjacentHTML('afterbegin', `
      <div class="ai-head"><b><span class="ai-badge" aria-hidden="true">${aiBadge}</span>${ai.dataset.title}</b>
      <button class="icon-btn" data-close-ai aria-label="${aiName()} 닫기"><i class="ti ti-x" aria-hidden="true"></i></button></div>`);
    app.insertAdjacentHTML('beforeend', `<button class="ai-tab" id="aiTab" aria-controls="ai"><i class="ti ti-sparkles" aria-hidden="true"></i><span>${ai.dataset.title} 열기</span></button>`);
  }

  // 2-4. 처음 상태: 왼쪽 메뉴는 '접힘'으로 두고 peekSide가 펼친 모양(.is-peek)을 입혀 시작 → 모든 화면이 펼쳐진 메뉴로 열림(통일)
  //      AI 패널은 페이지에 적힌 기본값(data-ai)을 따름
  //      휴대폰 폭에서는 AI 패널도 닫고 시작
  const narrow = matchMedia('(max-width: 900px)').matches;
  setSide(false);
  if (hasAi) setAi(narrow ? false : app.dataset.ai === 'open');
  // 첫 화면이 그려진 다음부터 패널 움직임을 켬 (페이지를 열 때마다 패널이 미끄러져 들어오면 거슬림)
  requestAnimationFrame(() => requestAnimationFrame(() => (app.dataset.motion = '')));

  // 2-5. 버튼 연결
  // 휴대폰 상단바 버튼: 서랍 메뉴를 열고 닫음 (PC에서는 CSS로 숨겨져 있음)
  $('#sideBtnTop').addEventListener('click', () => setSide(app.classList.contains('side-closed')));
  peekSide();   // PC: 접힌 메뉴에 마우스를 올리면 펼침 (아래 함수)
  if (hasAi) {
    $('#aiBtn').addEventListener('click', () => setAi(app.classList.contains('ai-closed')));
    $('#aiTab').addEventListener('click', () => setAi(true));
    $('[data-close-ai]').addEventListener('click', () => setAi(false));
  }
  $('.scrim').addEventListener('click', () => { setSide(false); if (hasAi) setAi(false); }); // 휴대폰: 바깥 누르면 닫기
}

// 왼쪽 메뉴 펼치기(true)/접기(false)
function setSide(open) {
  $('.app').classList.toggle('side-closed', !open);
  $('#side')?.classList.remove('is-peek');   // 직접 열고 닫으면 엿보기 상태는 정리
  $('#sideBtnTop')?.setAttribute('aria-expanded', open);   // 휴대폰 버튼의 열림 상태 (화면 읽기 프로그램용)
}
// 펼침(PC): 화면은 메뉴가 펼쳐진 채 열림. 마우스가 메뉴에 들어왔다 나가면 접히고, 다시 올리면 펼침
// - 펼칠 때 본문도 메뉴 폭만큼 함께 밀려남(layout.css)
// - 화면을 연 뒤 본문 위에서 마우스를 움직이기만 해서는 접히지 않음 → 화면을 넘길 때마다 본문이 출렁이지 않게
// - 들어올 때 120ms, 나갈 때 250ms를 기다림 → 마우스가 스쳐 지나가기만 해도 메뉴·본문이 출렁이는 것을 막음
// - 키보드 Tab으로 메뉴에 들어와도 펼침 (focusin/focusout)
// - PC 마우스·넓은 화면에서만. 휴대폰 폭에서는 기존 서랍이 그대로 동작
function peekSide() {
  const side = $('#side');
  const wide = () => matchMedia('(hover: hover) and (pointer: fine) and (min-width: 901px)').matches;
  let timer;
  const peek = (on, wait) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!on && document.body.classList.contains('side-dragging')) return;   // v0.39.48 너비를 끄는 동안은 접지 않음
      const closed = $('.app').classList.contains('side-closed');
      side.classList.toggle('is-peek', on && closed && wide());
    }, wait);
  };
  if (wide()) side.classList.add('is-peek');   // 처음 상태: 펼친 채 시작 (메뉴에서 다른 화면을 눌러 넘어와도 메뉴가 그대로 보임)
  side.addEventListener('pointerenter', () => peek(true, 120));
  side.addEventListener('pointerleave', () => peek(false, 250));
  side.addEventListener('focusin', () => peek(true, 0));
  side.addEventListener('focusout', (e) => { if (!side.contains(e.relatedTarget)) peek(false, 0); });
}

// 상단 버튼에 쓰는 패널 이름 (기본 'AI 패널')
const aiName = () => $('#ai')?.dataset.btn || 'AI 패널';

// AI 패널 열기(true)/닫기(false)
function setAi(open) {
  $('.app').classList.toggle('ai-closed', !open);
  const btn = $('#aiBtn');
  if (!btn) return;
  btn.setAttribute('aria-expanded', open);
  btn.classList.toggle('on', open);
  // #ai에 data-fixed가 있으면(학습 '용어 사전') 버튼 글자는 이름만 두고, 열림 상태는 버튼 색(.on)과 aria-expanded로 알림
  const fixed = $('#ai')?.dataset.fixed !== undefined;
  $('.label', btn).textContent = fixed ? aiName() : `${aiName()} ${open ? '닫기' : '열기'}`;
  btn.setAttribute('aria-label', `${aiName()} ${open ? '닫기' : '열기'}`);   // 좁은 화면에서 글자가 'AI'·'사전'으로 줄어도 이름은 그대로
}

/* ---------- 3. 메뉴를 따라다니는 표시: 마우스를 올린 메뉴로 표시 하나가 미끄러져 이동 ---------- */
// list: 메뉴 묶음, itemSel: 메뉴 하나, cls: 표시의 class, stretch: true면 메뉴 아래 밑줄(폭을 메뉴에 맞춤), false면 메뉴 뒤 바탕
// 마우스가 있는 PC에서만 켬 (휴대폰은 누를 때 가짜 hover가 남아 표시가 엉뚱한 곳에 머묾)
function addGlide(list, itemSel, cls, stretch = false) {
  if (!list || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const mark = document.createElement('span');
  mark.className = cls;
  mark.setAttribute('aria-hidden', 'true');
  list.prepend(mark);
  list.dataset.glide = '';

  const moveTo = (el) => {
    if (!el) return mark.classList.remove('show');   // 갈 곳이 없으면 제자리에서 흐려짐
    const y = el.offsetTop + (stretch ? el.offsetHeight : 0);
    const transform = `translate(${el.offsetLeft}px, ${y}px)` + (stretch ? ` scaleX(${el.offsetWidth / 100})` : '');
    if (!stretch) mark.style.height = `${el.offsetHeight}px`;
    if (!mark.classList.contains('show')) {
      // 숨어 있던 표시는 미끄러지지 않고 그 자리에서 나타남 (엉뚱한 곳에서 날아오지 않게)
      mark.style.transition = 'none';
      mark.style.transform = transform;
      mark.offsetWidth;                // 위치를 먼저 확정시킨 뒤 움직임을 다시 켬
      mark.style.transition = '';
      mark.classList.add('show');
      return;
    }
    mark.style.transform = transform;
  };
  const home = () => moveTo($(`${itemSel}.on`, list));   // 지금 화면 메뉴 (없으면 숨김)

  list.addEventListener('mouseover', (e) => {
    const el = e.target.closest(itemSel);
    if (el && list.contains(el)) moveTo(el);
  });
  list.addEventListener('mouseleave', home);
  home();
  // v0.39.48 글꼴이 늦게 와서 메뉴 높이가 바뀌거나, 새 메뉴에서 # 이동으로 지금 칸이 바뀌면 표시를 그 자리로 다시 맞춤
  list._home = home;
  document.fonts?.ready?.then(home);
}

/* ---------- 4. 로고 이미지 (여러 곳에서 재사용) ---------- */
// 심볼과 '모두의 리서치' 글자가 한 장에 들어 있는 가로형 로고 파일 (원본: 로고/최종키트/masters/modu-header-*.svg)
// 주소는 base.html의 IMG에 있음. 메뉴를 접으면 CSS가 같은 이미지의 왼쪽 심볼 부분만 잘라 보여 줌
// width·height는 원본 비율(903×256)을 알려 주는 값 → 이미지가 늦게 와도 자리가 미리 잡혀 화면이 덜컹이지 않음
const logoImg = (src) => `<img class="logo-img" src="${src}" alt="모두의 리서치" width="903" height="256">`;


/* ---------- 3. 상단 검색창 후보 목록 (v0.44, PM 2026-11-19) ----------
   원칙: 「보여 주기는 자동, 실행은 사람이」. 글자를 칠 때마다 회사 후보(최대 8곳)를 보여 주고,
   후보를 고르거나 맨 아래 「… 근거로 찾기」를 눌러야 근거 리서치로 넘어간다(엔진 실행은 그다음 화면에서 사람이 누를 때).
   Enter: 강조된 줄 → 그 줄 / 강조 없음 → 예전처럼 입력한 글 그대로 근거 리서치로(회사가 여럿이면 그 화면이 목록을 띄움).
   회사 목록을 못 받으면(로그인 전 등) 목록 없이 예전 동작 그대로. */
function bindTopSearch() {
  const form = document.querySelector('#top form.search');
  const inp = form && form.querySelector('input[name="q"]');
  const box = form && form.querySelector('#searchSug');
  if (!inp || !box) return;
  const e = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let cos = null, loading = null, at = -1, timer = 0;
  const load = () => loading || (loading = fetch('/api/universe', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null)).then((u) => { cos = (u && u.companies) || []; return cos; }).catch(() => { cos = []; return cos; }));
  const go = (q) => { location.href = `${URLS.chat}?q=${encodeURIComponent(q)}`; };
  const rows = () => [...box.querySelectorAll('[data-go]')];
  const mark = (i) => { const r = rows(); at = r.length ? (i + r.length) % r.length : -1; r.forEach((b, k) => b.setAttribute('aria-selected', String(k === at))); };
  const hide = () => { box.hidden = true; inp.setAttribute('aria-expanded', 'false'); at = -1; };
  const draw = async () => {
    const v = inp.value.trim();
    if (!v) return hide();
    const list = await load();
    if (inp.value.trim() !== v) return;   // 그사이 글자가 바뀜
    const low = v.toLowerCase();
    const hit = list.filter((c) => (c.name || '').toLowerCase().includes(low) || (c.ticker || '').startsWith(v))
      .sort((a, b) => ((b.name || '').startsWith(v) - (a.name || '').startsWith(v)) || (a.name || '').length - (b.name || '').length).slice(0, 8);
    box.innerHTML = hit.map((c) => `<li role="option"><button type="button" data-go="${e(c.name)}" aria-selected="false"><b>${e(c.name)}</b><span class="num">${e(c.ticker)}</span><span class="sec">${e(c.krx_sector || c.sector_desc || '')}</span></button></li>`).join('')
      + `<li role="option"><button type="button" class="free" data-go="${e(v)}" aria-selected="false"><i class="ti ti-search" aria-hidden="true"></i>「${e(v)}」 근거로 찾기</button></li>`
      + (list.length && !hit.length ? '<li class="none">일치하는 회사 없음 · 230개 회사 지원</li>' : '');
    box.hidden = false; inp.setAttribute('aria-expanded', 'true'); at = -1;
  };
  inp.addEventListener('focus', () => { load(); if (inp.value.trim()) draw(); }, { once: false });
  inp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(draw, 120); });
  inp.addEventListener('keydown', (ev) => {
    if (box.hidden) return;
    if (ev.key === 'ArrowDown') { ev.preventDefault(); mark(at + 1); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); mark(at - 1); }
    else if (ev.key === 'Escape') hide();
    else if (ev.key === 'Enter' && at >= 0) { ev.preventDefault(); go(rows()[at].dataset.go); }
  });
  box.addEventListener('mousedown', (ev) => ev.preventDefault());   // 고르는 동안 입력칸 포커스 유지
  box.addEventListener('click', (ev) => { const b = ev.target.closest('[data-go]'); if (b) go(b.dataset.go); });
  inp.addEventListener('blur', () => setTimeout(hide, 150));
}
