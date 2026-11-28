// 근거 리서치 화면 전용 동작 — 모두의리서치 엔진 API 약속 v1 (엔진 v0.36)
// 원칙(인계 묶음): ① 화면은 /api/만 부르고 엔진은 고치지 않음 ② 엔진이 준 글자는 바꾸지 않고 배치만
//                 ③ 「이 결과가 아닌 것」「아직 모르는 것」·값 종류 이름표·AI 모델 호출 수는 숨기지 않음
// 공통 도구(core.js의 $·Store, ui.js의 toast, layout.js의 setAi)를 그대로 쓰고, 이 화면 이름들은 아래 묶음 안에만 둔다.
(() => {
'use strict';

/* ---------- 1. 작은 도구 ---------- */
const view = () => document.getElementById('view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
const qs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');   // 기준 날짜의 +가 공백이 되지 않게 꼭 encode
const KEY = (k) => `rs:${k}`;   // 이 화면 편의 기록(브라우저 저장). 사용자 기록 자체는 엔진에 있음

/* ---------- 2. API: 쿠키(mrn_owner·mrn_csrf)와 보안 확인(X-CSRF-Token) — 약속서 1.2·1.3 ---------- */
const csrf = () => { const m = document.cookie.match(/(?:^|; )mrn_csrf=([^;]+)/); return m ? m[1] : ''; };
class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
async function api(path, opt = {}) {
  const o = { method: opt.method || 'GET', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin' };
  if (o.method !== 'GET') o.headers['X-CSRF-Token'] = csrf();
  if (opt.body !== undefined) o.body = JSON.stringify(opt.body);
  const r = await fetch(path, o);
  if (opt.raw) { if (!r.ok) throw new ApiError(r.status, await errText(r)); return r; }
  let data = null; try { data = await r.json(); } catch (e) { /* 몸통이 없는 응답 */ }
  if (!r.ok) {
    const d = data && data.detail;
    const msg = typeof d === 'string' ? d : (d && Array.isArray(d.issues)) ? d.issues.map((i) => i.message).join(' / ') : (d && typeof d.message === 'string') ? d.message : `요청 실패 (${r.status})`;
    throw new ApiError(r.status, msg);
  }
  return data;
}
async function errText(r) { try { const d = (await r.json()).detail; return typeof d === 'string' ? d : JSON.stringify(d); } catch (e) { return `요청 실패 (${r.status})`; } }
// 엔진 오류 문장은 그대로 보여 주고, 화면 안내는 따로 덧붙인다 (체크리스트 E3)
function errBox(e) {
  const hint = e.status === 403 ? '보안 확인 실패 · 화면 새로고침 필요'
    : e.status === 404 ? '질문하기 첫 화면에서 다시 시작'
    : e.status === 409 ? '엔진 작업 중 · 잠시 뒤 다시 시도'
    : e.status === 502 ? '' : '';
  return `<div class="rs-err" role="alert"><p><b>엔진 응답</b> ${esc(e.message)}</p>${hint ? `<p class="muted">${hint}</p>` : ''}${e.status === 404 ? '<p><a class="btn" href="#/">질문하기로</a></p>' : ''}</div>`;
}

/* ---------- 3. 상태 ---------- */
const S = {
  company: Store.get(KEY('company'), { ticker: '005930', name: '삼성전자' }),
  date: sessionStorage.getItem(KEY('date')) || '',
  door: Store.get(KEY('door'), 'ask'),
  universe: null,
};
const cutoff = () => (S.date ? `${S.date}T16:00:00+09:00` : '');   // 장 마감 뒤 기준 (A5)
const seenKey = (t, c) => `${t}:${c}`;
const markSeen = (t, c) => { const s = Store.get(KEY('seen'), {}); s[seenKey(t, c)] = Date.now(); Store.set(KEY('seen'), s); };

/* 지금 어디쯤 (A6) · 화면 안 탭 표시 */
function crumbs(level) {
  const names = ['무엇을 할까', '회사', '질문', '답', '근거'];
  $('#crumbs').innerHTML = level < 0 ? '' : names.map((n, i) => `<li class="${i < level ? 'ok' : i === level ? 'on' : ''}"${i === level ? ' aria-current="step"' : ''}><span class="n">${i < level ? '<i class="ti ti-check" aria-hidden="true"></i>' : i + 1}</span><span class="t">${n}</span></li>`).join('');
}
function tab(h) { document.querySelectorAll('.rs-tabs a').forEach((a) => a.toggleAttribute('aria-current', a.dataset.tab === h)); }

/* ---------- 4. 읽기 쉬운 배치 (B5) — 글자는 그대로, 나누고 묶기만 ---------- */
const CAUTION = /인과 아님|인과가 아닙니다|컨센서스 아님|보지 마세요|구분되지 않음|견주어 보세요/;
const deco = (s) => esc(s).replace(/\d{4}-\d{2}-\d{2}(~\d{4}-\d{2}-\d{2})?/g, (m) => `<span class="rs-date">${m}</span>`).replace(/\(([^()]*)\)/g, '<span class="rs-paren">($1)</span>');
function body(part) {
  if (part.includes(' / ')) return part.split(' / ').map((g) => `<div>${body(g)}</div>`).join('');
  const bits = part.split(/, (?![^()]*\))/);
  if (bits.length >= 3 && bits.every((b) => /^[^\s]{1,12} [-+]?[\d.,]+[%건개원배조억]*$/.test(b.trim()))) return `<div class="rs-chips">${bits.map((b) => `<span>${deco(b)}</span>`).join('')}</div>`;
  if (bits.length >= 3 && part.length > 60) return `<ul>${bits.map((b) => `<li>${deco(b)}</li>`).join('')}</ul>`;
  return deco(part);
}
function pretty(text) {
  const t = String(text ?? '');
  const i = t.indexOf(' — ');
  let html;
  if (i > 0) html = `<div class="rs-pt">${deco(t.slice(0, i))}</div><div class="rs-bd">${body(t.slice(i + 3))}</div>`;
  else { const m = t.match(/^(\d[\d,]*건),\s(.+)$/); html = m ? `<div class="rs-pt">${deco(m[1])}</div><div class="rs-bd">${body(m[2])}</div>` : `<div>${body(t)}</div>`; }
  return CAUTION.test(t) ? `<div class="rs-box caution"><span aria-hidden="true">ⓘ</span>${html}</div>` : html;
}
const MARK = { fact: '●', calc: '◆', estimate: '○' };
const tier = (t, label) => `<span class="tier ${esc(t)}"><i aria-hidden="true">${MARK[t] || '·'}</i>${esc(label || t)}</span>`;
function cell(v) {
  if (v && typeof v === 'object' && v.url) return safeUrl(v.url) ? `<a href="${esc(safeUrl(v.url))}" target="_blank" rel="noopener noreferrer">${esc(v.text || '원문')}</a>` : esc(v.text || '');
  return esc(v ?? '');
}

/* 화면 표시용 짧은 이름 — 엔진 원래 제목(질문형)은 마우스를 올리면 보이게 title 속성으로 남김.
   엔진에 없는 id(내가 만든 질문 등)는 엔진 제목을 그대로 씀. 카드 설명(sub)과 답 첫 문장(headline)은 엔진 글자 그대로 */
const CARD = { events: '최근 주요 사건', price: '주가 흐름·매매 주체', earnings: '실적 요약', macro: '환율·금리 영향',
  holders: '대주주·지분 변동', relations: '함께 움직인 지표', forecasts: '증권사 실적 전망', edi: '주가 선반영 햇수',
  nowcast: '이번 분기 매출 조기 추정', attention: '관심도 추이', reaction: '공시별 과거 주가 반응' };
/* 엔진 v0.37의 짧은 이름(short)은 이 표에 없는 새 카드에만 씀(PM 회신: 엔진 이름을 화면 쪽에 맞추기로 함) */
/* 시연: 작은 흠 정리 (PM 2026-11-15) — 기준 날짜를 한국 시각으로 */
function fmtCut(v) {
  if (!v) return '지금';
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/T16:00:00(\.0+)?\+09:00$/.test(s)) return `${s.slice(0, 10)} 장 마감(16:00)`;
  const d = new Date(s); if (isNaN(d)) return s;
  const k = new Date(d.getTime() + 9 * 3600 * 1000).toISOString();   // 한국 시각 = 세계 표준시 + 9시간
  return `${k.slice(0, 10)} ${k.slice(11, 16)} (한국 시각)`;
}
const cardName = (id, t, s) => CARD[id] || s || t || '직접 한 질문';
/* 문 제목은 엔진 문구(「~하기」꼴) 대신 명사형으로 끝맺음: [대상, 제목, 설명] */
const DOOR = { ask: ['처음 이용', '회사별 근거 정리', '회사 선택 → 질문 카드 → 근거가 붙은 답'], test: ['내 생각이 있을 때', '내 가정 비교', '내 가정 vs 증권사·다른 사람·실제 결과'],
  check: ['숫자 직접 확인', '확인서 재계산', '같은 근거로 다시 계산 · 단계별 추적'] };
const GROUP_SUB = { past: '공시·통계 기록 사실', market: '주가·매매·연동 지표', ahead: '전망·「이 가정이라면」 계산 · 사실과 구분' };

/* ---------- 5. 질문하기: 세 개의 문(A1) · 회사(A2) · 기준 날짜(A5) · 질문 카드(A3·A4) ---------- */
/* 모드 구분 (B13): 지금 화면이 쉬운 화면임을 첫머리에 표시 + 전문가 모드 사용 시점. 엔진 쉬운 화면의 안내를 요약형으로 옮김 */
const EXPERT_USE = [['단계 전체', '단계 연결 그림 · 단계별 결과·근거·오류'], ['값 변경', '기간·비교 지표·자기자본비용·성장률 변경 후 재계산'],
  ['원문 대조', '사업보고서 전체 검색 · 공시 재무(XBRL) 대조'], ['증권사 보고서', '보고서 등록·승인·비교'],
  ['표현 검사', '내 글의 숫자·판단 표현 근거 점검'], ['근거 지도', '회사별 자료 현황']];
function modeBar() {
  const eng = (document.querySelector('.app')?.dataset.engine || '').replace(/\/$/, '');
  return `<section class="rs-mode" aria-label="화면 모드">
    <p class="rs-mode-now"><b>지금 화면: 쉬운 화면</b><span>답과 근거 읽기 · 출처 확인</span></p>
    <details class="rs-fold"><summary>전문가 모드 사용 시점</summary><div>
      <p class="rs-mode-rule"><b>읽고 확인</b> → 쉬운 화면 · <b>값 변경·자료 추가·원문 대조</b> → 전문가 모드</p>
      <dl class="rs-kv">${EXPERT_USE.map(([a, d]) => `<dt>${esc(a)}</dt><dd>${esc(d)}</dd>`).join('')}</dl>
      <p class="muted" style="font-size:13px">계산은 두 화면 동일 · 전문가 모드는 같은 계산을 단계별로 열어 둔 엔진 화면 · 팀 내부용</p>
      ${eng ? `<p><a class="btn" href="${URLS.expert_mode}" aria-label="전문가 모드 열기">전문가 모드 열기 <i class="ti ti-chevron-right" aria-hidden="true"></i></a></p>` : ''}
    </div></details></section>`;
}
async function viewHome() {
  crumbs(0); tab('#/');
  view().innerHTML = `
    <section class="rs-head"><h2>근거로 답하는 질문 카드</h2><p>질문 카드 선택 → 공시·통계·시세 근거로 정리<br>결론 대신 판단 재료와 출처 제공</p></section>
    ${modeBar()}
    <section class="rs-doors" id="doors" aria-label="세 개의 문"><div class="rs-empty">불러오는 중…</div></section>
    <section class="card" aria-label="회사와 기준 날짜">
      <div class="rs-pick">   <!-- 이름표 · 입력칸 · 아래 줄을 같은 3줄 격자에 두어 좌우 시작점을 맞춤 -->
        <div class="rs-pick-col">
          <label class="rs-label" for="co-q">회사 이름 또는 종목코드</label>
          <div class="rs-co-box"><input class="rs-input" id="co-q" type="search" autocomplete="off" placeholder="예: 삼성, 005930">
            <ul class="rs-co-list" id="co-list" hidden></ul></div>
          <div class="rs-picked rs-below" id="co-picked"></div>
        </div>
        <div class="rs-pick-col">
          <label class="rs-label" for="cut">기준 날짜</label>
          <input class="rs-input" id="cut" type="date" value="${esc(S.date)}">
          <p class="rs-note rs-below">비우면 지금 · 고른 날 장 마감(16:00) 전 자료만 사용</p>
        </div>
      </div>
    </section>
    <section id="cards" class="rs-view"></section>
    <section id="free"></section>
    <section id="guide"></section>`;
  $('#cut').addEventListener('change', (e) => { S.date = e.target.value; sessionStorage.setItem(KEY('date'), S.date); });
  bindPicker(); renderFree(); loadGuide();
  takeTopQuery().finally(() => { renderPicked(); loadCards(); });   // 시연: AI에게 질문 숨김 — 위쪽 검색창 글을 먼저 받고 회사 카드 그리기
}
function renderDoors(doors) {
  $('#doors').innerHTML = doors.map((d) => `
    <button class="rs-door" type="button" data-door="${esc(d.id)}" aria-pressed="${d.id === S.door}">
      <span class="for">${esc(DOOR[d.id]?.[0] || d.for)}</span><h3>${esc(DOOR[d.id]?.[1] || d.title)}</h3><p>${esc(DOOR[d.id]?.[2] || d.sub)}</p></button>`).join('');
  $('#doors').onclick = (e) => {
    const b = e.target.closest('[data-door]'); if (!b) return;
    S.door = b.dataset.door; Store.set(KEY('door'), S.door);
    if (S.door === 'check') { location.hash = '#/verify'; return; }
    loadCards();
  };
}
async function ensureUniverse() { if (!S.universe) S.universe = await api('/api/universe'); return S.universe; }
function bindPicker() {
  const q = $('#co-q'); const list = $('#co-list');
  q.addEventListener('input', async () => {
    const v = q.value.trim();
    if (!v) { list.hidden = true; return; }
    let u; try { u = await ensureUniverse(); } catch (e) { list.hidden = false; list.innerHTML = `<li>${errBox(e)}</li>`; return; }
    const hit = u.companies.filter((c) => c.name.includes(v) || c.ticker.startsWith(v)).slice(0, 30);
    list.hidden = false;
    list.innerHTML = hit.length ? hit.map((c) => `<li><button type="button" data-t="${esc(c.ticker)}" data-n="${esc(c.name)}"><b>${esc(c.name)}</b><span class="num muted">${esc(c.ticker)}</span><span class="muted">${esc(c.krx_sector || c.market)}</span></button></li>`).join('')
      : '<li class="rs-empty">검색 결과 없음 · 230개 회사만 지원</li>';
  });
  list.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-t]'); if (!b) return;
    S.company = { ticker: b.dataset.t, name: b.dataset.n }; Store.set(KEY('company'), S.company);
    { const r = Store.get(KEY('coRecent'), []).filter((x) => x.ticker !== S.company.ticker); r.unshift(S.company); Store.set(KEY('coRecent'), r.slice(0, 6)); }   // v0.39.35 최근 본 회사
    q.value = ''; list.hidden = true; renderPicked(); loadCards();
  });
}
function renderPicked() {
  const n = Object.keys(Store.get(KEY('seen'), {})).filter((k) => k.startsWith(`${S.company.ticker}:`)).length;
  $('#co-picked').innerHTML = `<span class="muted">고른 회사</span><strong>${esc(S.company.name)}</strong><span class="num muted">${esc(S.company.ticker)}</span><span class="chip">살펴본 질문 ${n}개</span>`;
  showQuote(S.company.ticker, $('#co-picked'));   // 연구용 데이터: KIS 현재가(스위치)
}
async function loadCards() {
  const box = $('#cards'); if (!box) return;
  box.innerHTML = '<div class="rs-empty">질문 카드를 불러오는 중…</div>';
  let c; let mine = { cards: [] };
  try { c = await api(`/api/easy/cards?${qs({ company: S.company.ticker })}`); } catch (e) { box.innerHTML = errBox(e); return; }
  try { mine = await api('/api/mycards'); } catch (e) { /* 내 질문 카드는 없어도 됨 */ }
  renderDoors(c.doors || []);
  const seen = Store.get(KEY('seen'), {});
  const cards = (c.cards || []).filter((x) => (x.doors || []).includes(S.door));
  const groups = c.groups || [];   // D9: 내 질문 카드는 엔진이 group 'mine'·id 'my:…'로 이 목록에 넣어 줌(있을 때만)
  box.innerHTML = groups.map((g) => {
    const list = cards.filter((x) => x.group === g.id);
    if (!list.length) return '';
    return `<div class="rs-group"><div><h3>${esc(g.title)}</h3><p class="muted" style="font-size:13px">${esc(GROUP_SUB[g.id] || g.sub)}</p></div><div class="rs-cards">${list.map((x) => `
      <button class="rs-card" type="button" data-card="${esc(x.id)}" title="${esc(x.title)}" ${x.ok ? '' : 'disabled aria-disabled="true"'}>
        <span class="top-row"><span class="chip k-${esc(x.kind)}">${esc(x.kind)}</span>${seen[seenKey(S.company.ticker, x.id)] ? '<span class="seen"><i class="ti ti-check" aria-hidden="true"></i> 본 질문</span>' : ''}</span>
        <span class="t">${esc(cardName(x.id, x.title, x.short))}</span><span class="s">${esc(x.sub)}</span>${x.ok ? '' : `<span class="why">${esc(x.why)}</span>`}
      </button>`).join('')}</div></div>`;
  }).join('') || '<div class="rs-empty">해당 질문 카드 없음</div>';
  // D9: 내 질문 카드 숨기기 · 묶음 파일 내보내기 · 받은 묶음 가져오기 (카드 단추 안에 단추를 넣을 수 없어 따로 줄로)
  const mc = mine.cards || [];
  box.insertAdjacentHTML('beforeend', `<details class="rs-fold" id="mc-fold"><summary>내가 만든 질문 · ${mc.length}개</summary><div style="display:flex;flex-direction:column;gap:12px">
    ${mc.length ? `<ul class="rs-lines">${mc.map((m) => `
      <li class="rs-line rs-mc"><div><div class="lbl">${esc(m.title || m.id)}</div><div class="node">단계 ${esc((m.node_types || []).length)}개 · ${esc(m.origin === 'imported' ? '받은 묶음' : '직접 만듦')}</div></div>
      <div class="rs-actions"><button class="btn" type="button" data-mc-export="${esc(m.id)}">내보내기</button><button class="btn" type="button" data-mc-hide="${esc(m.id)}">숨기기</button></div></li>`).join('')}</ul>` : '<p class="muted">만든 카드 없음 · 받은 묶음 가져오기 또는 전문가 모드(팀 내부용)에서 저장</p>'}
    <label class="rs-drop" for="mc-file" style="padding:24px">
      <input id="mc-file" type="file" accept=".json,application/json">
      <span class="ic"><i class="ti ti-upload" aria-hidden="true"></i></span>
      <b>받은 묶음 가져오기</b>
      <span class="muted">내보내기 JSON · 지문 검사 · 실행 전 검사 통과 시 추가</span>
      <span class="file" id="mc-name"></span>
    </label><div id="mc-out"></div></div></details>`);
  $('#mc-file').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    $('#mc-name').textContent = f.name;
    let bundle; try { bundle = JSON.parse(await f.text()); } catch (err) { $('#mc-out').innerHTML = '<div class="rs-err">JSON 아님 · 「내보내기」로 받은 파일 필요</div>'; return; }
    try { const r = await api('/api/mycards/import', { method: 'POST', body: { bundle } }); toast(`가져오기 완료 · ${r.title || r.id}`); await loadCards(); const fd = $('#mc-fold'); if (fd) fd.open = true; }
    catch (err) { $('#mc-out').innerHTML = errBox(err); }
  };
  box.onclick = async (e) => {
    const ex = e.target.closest('[data-mc-export]');
    if (ex) { try { const r = await api(`/api/mycards/${encodeURIComponent(ex.dataset.mcExport)}/export`, { raw: true }); saveBlob(await r.blob(), `내질문카드_${ex.dataset.mcExport}.json`); } catch (err) { toast(err.message); } return; }
    const hd = e.target.closest('[data-mc-hide]');
    if (hd) { try { await api(`/api/mycards/${encodeURIComponent(hd.dataset.mcHide)}/hide`, { method: 'POST', body: {} }); toast('숨김 완료'); loadCards(); } catch (err) { toast(err.message); } return; }
    const b = e.target.closest('[data-card]'); if (b && !b.disabled) runCard(b.dataset.card);
  };
}
/* 시연: AI에게 질문 숨김 (PM 2026-11-15) — 위쪽 검색창 등에서 ?q=글 로 들어오면 근거 리서치가 받는다.
   글 안에 회사 이름·종목코드가 있으면 그 회사를 고르고, 남은 글은 「자유 질문」으로 해석까지 진행(실행은 사람이 「이대로 조사」를 눌러야 함).
   회사 이름 일부만 있으면(예: 삼성) 회사 고르기 목록을 띄운다. */
async function takeTopQuery() {
  const raw = (param('q') || '').trim(); if (!raw) return;
  history.replaceState(null, '', location.pathname + location.hash);   // 새로고침해도 다시 묻지 않게
  let rest = raw;
  try {
    const u = await ensureUniverse();
    let hit = u.companies.filter((c) => raw.includes(c.name) || raw.includes(c.ticker)).sort((a, b) => b.name.length - a.name.length)[0];
    if (!hit) {
      const part = u.companies.filter((c) => c.name.includes(raw));
      if (part.length === 1) hit = part[0];
      else if (part.length > 1) { const q = $('#co-q'); q.value = raw; q.dispatchEvent(new Event('input')); q.focus(); return; }
    }
    if (hit) {
      S.company = { ticker: hit.ticker, name: hit.name }; Store.set(KEY('company'), S.company);
      rest = raw.replace(hit.name, '').replace(hit.ticker, '').trim()
        .replace(/^(에\s*대해서?|에\s*대한|에서|의|은|는|이|가|을|를|에|도|과|와)(?=\s|$)\s*/, '').trim();   // v0.39.11: 「삼성전자의 …」→「…」
    }
  } catch (e) { /* 회사 목록을 못 받아도 자유 질문으로 진행 */ }
  if (rest && $('#free-q')) { $('#free-q').value = rest; freeAsk(); setTimeout(() => $('#free')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300); }
}
/* 직접 물어보기 (A7): /api/agent/assemble → 「이렇게 이해했어요」 → 사람이 눌러야 실행(/api/runs, 엔진 참고 화면과 같은 흐름) */
const FREE_EX = [['실적·현금흐름', '2025년 영업이익과 현금흐름은?'], ['수급 엇갈림', '외국인 수급과 주가가 엇갈린 날은?'],
  ['환율 영향', '환율 영향 크기는 얼마야?'], ['변동성·국면', '변동성과 하락장 국면은?'], ['공시 뒤 반응', '공시 후 주가 반응은?']];
function renderFree() {
  const el = $('#free'); if (!el) return;
  el.innerHTML = `<div class="card" style="display:flex;flex-direction:column;gap:12px"><div class="card-h"><h2>자유 질문</h2><span class="muted" style="font-size:13px">카드에 없는 질문 · 규칙으로 해석</span></div>
    <form class="rs-actions" id="free-f"><input class="rs-input" id="free-q" style="flex:1;min-width:220px" maxlength="200" placeholder="예: 환율 영향 크기는 얼마야?" aria-label="직접 물어볼 질문"><button class="btn btn-v">물어보기</button></form>
    <div class="rs-actions" aria-label="질문 예시">${FREE_EX.map(([t, q]) => `<button class="chip rs-ex" type="button" data-q="${esc(q)}">${esc(t)}</button>`).join('')}</div>
    <p class="rs-note">투자 판단은 하지 않음 · 카드에 있는 질문은 카드가 더 정확</p>
    <div id="free-out"></div></div>`;
  el.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => { $('#free-q').value = b.dataset.q; $('#free-q').focus(); $('#free-out').innerHTML = ''; }; });
  $('#free-f').onsubmit = (e) => { e.preventDefault(); freeAsk(); };
}
async function freeAsk(pick) {
  const q = $('#free-q').value.trim(); if (!q) { toast('질문 입력 필요'); return; }
  const question = q.includes(S.company.name) ? q : `${S.company.name} ${q}`;
  const out = $('#free-out'); out.innerHTML = '<div class="rs-empty">해석 중…</div>';
  let r; try { r = await api('/api/agent/assemble', { method: 'POST', body: { question, pick: pick || null, cutoff: cutoff() } }); } catch (e) { out.innerHTML = errBox(e); return; }
  const targets = r.targets || []; const gaps = r.gaps || []; const choices = r.choices || [];
  const ok = r.doc && !(r.issues || []).length && targets.length;
  out.innerHTML = `<div class="rs-box ${ok ? 'not' : 'unk'}"><h3>이렇게 이해했어요</h3>
      <ul>${targets.map((t) => `<li>${esc(t.label)}</li>`).join('') || '<li>알아본 항목 없음</li>'}</ul>
      ${gaps.length ? `<p><b>아직 답할 수 없는 것</b> ${gaps.map((g) => esc(g.label || g.text || g)).join(' · ')}</p>` : ''}
      ${(r.notes || []).map((n) => `<p class="muted" style="font-size:13px">${esc(n)}</p>`).join('')}
      ${(r.issues || []).map((i) => `<p class="muted" style="font-size:13px">ⓘ ${esc(i.message || i)}</p>`).join('')}</div>
    ${choices.length ? `<div class="rs-actions" aria-label="뜻 고르기">${choices.map((c) => `<button class="btn" type="button" data-pick="${esc(c.id ?? c.value ?? c.label)}">${esc(c.label || c.title || c.text || c.id)}</button>`).join('')}</div>` : ''}
    ${ok ? '<p class="rs-actions"><button class="btn btn-v" type="button" id="free-run">이대로 조사</button><span class="muted" style="font-size:13px;align-self:center">AI 모델 호출 없음 · 규칙으로 실행</span></p>'
      : '<p class="rs-note">해석하지 못한 질문 · 위 질문 카드나 예시 낱말 사용</p>'}`;
  out.querySelectorAll('[data-pick]').forEach((b) => { b.onclick = () => freeAsk(b.dataset.pick); });
  guideOffer(q, !!ok);   // 시연: AI 길잡이 연결
  if (ok) $('#free-run').onclick = async () => {
    const doc = { ...r.doc, cutoff: cutoff(), meta: { ui: 'easy', company: S.company.ticker, card: '', question: q, planned_by: r.method || 'rule' } };
    try { const x = await api('/api/runs', { method: 'POST', body: { doc } }); location.hash = `#/run/${x.id}`; } catch (e) { out.insertAdjacentHTML('beforeend', errBox(e)); }
  };
}

/* 시연: AI 길잡이 연결 (PM 2026-11-15) — 엔진 원래 화면(easy.js)의 guideOffer/guide 를 옮김. 실행은 사람이 누름 */
const guideOn = () => !!(S.guideAvail && Store.get(KEY('guideOn'), false));
const aiLeftText = (u) => `오늘 남은 AI 길잡이 ${u.calls_left}회 · ${Math.floor(u.seconds_left / 60)}분`;   // T2·T3 (PM 2026-11-15)
function guideOffer(q, understood) {
  if (!guideOn()) return;
  const out = $('#free-out'); if (!out) return;
  out.insertAdjacentHTML('beforeend', `<div id="free-guide" style="margin-top:12px">${understood
    ? '<p class="rs-note">원하던 내용이 아니면 <a href="#" id="g-go">AI 길잡이에게 바꿔 달라고 하기</a></p>'
    : '<div class="rs-box unk"><b>질문을 다 알아듣지 못했어요.</b> <button class="btn btn-v" type="button" id="g-go">AI 길잡이에게 바꿔 달라고 하기</button></div>'}</div>`);
  $('#g-go').onclick = (e) => { e.preventDefault(); guideAsk(q); };
}
async function guideAsk(q) {
  const box = $('#free-guide'); if (!box) return;
  box.innerHTML = '<div class="rs-empty">AI 길잡이가 질문을 살펴보는 중…</div>';
  let r; try { r = await api('/api/guide/translate', { method: 'POST', body: { question: q, company: S.company.ticker, use_model: true } }); }
  catch (e) { box.innerHTML = errBox(e); return; }
  const ai = r.mode === 'model' && r.ai_written;
  const sug = (r.suggestions || []).map((s) => `<button class="chip rs-ex" type="button" data-gcard="${esc(s.id)}">${esc(s.title)}</button>`).join(' ');
  box.innerHTML = `<div class="rs-box ${ai ? 'not' : 'unk'}">
    ${r.ai_limit ? `<p><b>${esc(r.ai_limit.reason)}</b> — AI 없이 규칙으로 찾았어요. 한도가 풀리면 다시 쓸 수 있어요.</p>` : ''}
    <h3>${ai ? `<span class="chip chip-ai">AI 작성 · ${esc(r.model || '')}</span> AI 길잡이 제안` : r.refused ? '판단은 드리지 않아요' : '가까운 질문 <span class="muted" style="font-size:13px">· 규칙으로 찾음 (AI 아님)</span>'}</h3>
    ${r.why ? `<p>${esc(r.why)}</p>` : ''}
    ${r.rewrite ? `<p>이렇게 물어볼까요? <b>「${esc(r.rewrite)}」</b> <button class="btn" type="button" id="g-use">이 질문으로 물어보기</button></p>` : ''}
    ${r.card ? `<p>가장 가까운 질문 카드: <button class="chip rs-ex" type="button" data-gcard="${esc(r.card.id)}">${esc(r.card.title)}</button></p>` : ''}
    ${sug ? `<p>${r.refused ? '판단 재료를 볼 수 있는 질문' : (r.card || r.rewrite) ? '규칙으로 찾은 다른 후보' : '이 질문들이 가까워요'}: ${sug}</p>` : ''}
    ${ai ? `<p class="muted" style="font-size:13px">AI 호출 ${esc(r.model_calls)}회 · 숫자·판단 없음 · 실행은 직접 누름</p>` : ''}
    ${(r.checks || []).length ? `<p class="muted" style="font-size:13px">안전 검사로 뺀 것: ${r.checks.map(esc).join(' / ')}</p>` : ''}</div>`;
  box.querySelectorAll('[data-gcard]').forEach((b) => { b.onclick = () => runCard(b.dataset.gcard); });
  if ($('#g-use')) $('#g-use').onclick = () => { $('#free-q').value = r.rewrite; freeAsk(); };
  if (r.ai_usage && $('#ai-left')) $('#ai-left').textContent = aiLeftText(r.ai_usage);   // T3 남은 양
}

async function loadGuide() {   // A8: 기본은 꺼짐, 엔진이 available일 때만 켜기 단추
  const el = $('#guide'); if (!el) return;
  let g; try { g = await api('/api/guide/status'); } catch (e) { return; }
  S.guideAvail = !!g.available;   // 시연: AI 길잡이 연결
  const on = Store.get(KEY('guideOn'), false) && g.available;
  el.innerHTML = `<div class="card" style="display:flex;gap:16px;align-items:center;justify-content:space-between;flex-wrap:wrap">
    <div><h3 style="font-size:16px">AI 길잡이 ${on ? `<span class="chip chip-ai">AI 작성 · ${esc(g.model || '')}</span>` : ''}</h3>
    <p class="muted" style="font-size:14px">${g.available ? '질문을 앱 용어로 변환 · 숫자·판단은 만들지 않음' : 'AI 길잡이 미연결 · 질문 카드는 AI 없이 사용 가능'}</p></div>
    <button class="btn" type="button" id="guide-btn" ${g.available ? '' : 'disabled'}>${on ? '끄기' : '켜기'}</button></div>`;
  $('#guide-btn').onclick = () => { Store.set(KEY('guideOn'), !on); loadGuide(); };
  if (on) fetch('/accounts/ai-usage/').then((x) => (x.ok ? x.json() : null)).then((u) => {   // T3 남은 양
    if (u) el.querySelector('.card > div').insertAdjacentHTML('beforeend', `<p class="muted" id="ai-left" style="font-size:13px">${esc(aiLeftText(u))}</p>`);
  }).catch(() => {});
}

/* ---------- 6. 실행과 진행 (B1) ---------- */
const SPECIAL = { reaction: '#/reaction', attention: '#/attention' };
async function runCard(card, opt = {}) {
  if (SPECIAL[card]) { markSeen(S.company.ticker, card); location.hash = SPECIAL[card]; return; }
  const company = opt.company || S.company.ticker;
  const cut = opt.cutoff !== undefined ? opt.cutoff : cutoff();
  try {
    const r = await api('/api/easy/run', { method: 'POST', body: { card, company, cutoff: cut } });
    markSeen(company, card);
    location.hash = `#/run/${r.id}`;
  } catch (e) { view().insertAdjacentHTML('afterbegin', errBox(e)); window.scrollTo(0, 0); }
}
const STEP = { T: '자료 찾기', N: '계산', V: '검사' };
const ST = { waiting: '준비 중', queued: '기다리는 중', running: '하는 중', succeeded: '끝남', partial: '일부 보류', held: '보류', failed: '실패', blocked: '막힘', cancelled: '취소됨', skipped: '건너뜀' };
async function viewRun(id) {
  crumbs(2); tab('');
  view().innerHTML = `<section class="card"><div class="card-h"><h2>정리 중</h2><span class="chip" id="run-st">시작</span></div>
    <p class="muted" style="margin-bottom:12px">질문 이해 → 자료 찾기 → 계산 → 정리 · 0.5초마다 확인</p><ol class="rs-steps" id="run-nodes"></ol></section>`;
  const mine = location.hash;
  while (location.hash === mine) {
    let r;
    try { r = await api(`/api/runs/${encodeURIComponent(id)}`); } catch (e) { view().innerHTML = errBox(e); return; }
    if (location.hash !== mine) return;
    $('#run-st').textContent = ST[r.status] || r.status;
    const nodes = r.order ? r.order.map((o) => r.nodes.find((n) => n.node_id === o)).filter(Boolean) : r.nodes;
    $('#run-nodes').innerHTML = (nodes || []).map((n) => `<li class="st-${esc(n.status)}"><span class="rs-dot" aria-hidden="true"></span>
      <div><b>${esc(STEP[(n.node_type || '')[0]] || '단계')}</b> <span class="num muted">${esc(n.node_type)}</span> · ${esc(ST[n.status] || n.status)}
      ${n.reason ? `<div class="muted" style="font-size:13px">${esc(n.reason)}</div>` : ''}</div></li>`).join('');
    // F6: 실행은 waiting으로 만들어진 뒤 queued·running이 됨. 셋 다 「진행 중」으로 보고 계속 기다림
    if (!['waiting', 'queued', 'running'].includes(r.status)) { location.replace(`#/answer/${id}`); return; }
    await new Promise((res) => setTimeout(res, 500));
  }
}

/* ---------- 7. 답 카드 (B2~B13 · C1 · C4 · D1 · D3 · D5 · D6) ---------- */
let A = null;
async function viewAnswer(id) {
  crumbs(3); tab('');
  view().innerHTML = '<div class="rs-empty">답 카드를 불러오는 중…</div>';
  try { A = await api(`/api/easy/answer/${encodeURIComponent(id)}`); } catch (e) { view().innerHTML = errBox(e); return; }
  const a = A;
  // 다른 답의 근거가 남아 있지 않게 서랍을 비우고 닫음
  $('#evidence').innerHTML = '<p class="muted">「근거 ›」 선택 시 숫자의 출처 표시</p>';
  setAi(false);
  remember(a, id);
  const dt = a.data_through ? Object.entries(a.data_through).map(([k, v]) => `${esc(k)} <span class="rs-date">${esc(v)}</span>`).join(' · ') : '';
  const steps = (a.process && a.process.steps) || [];
  const notThis = [a.not_this, ...(a.notices || []), ...(a.limits || [])].filter(Boolean);
  view().innerHTML = `
  <section class="card" style="display:flex;flex-direction:column;gap:12px">
    ${a.repaired_from ? `<p><span class="chip">고쳐서 다시 실행한 답 · 원래 실행 <span class="num">${esc(String(a.repaired_from).slice(0, 8))}</span></span></p>` : ''}
    <div class="rs-meta">${a.kind ? `<span class="chip k-${esc(a.kind)}">${esc(a.kind)}</span>` : ''}<!-- 시연: 빈 칩 숨김 -->${a.status === 'partial' ? '<span class="chip">일부 단계 보류 — 아래 「보류된 단계」</span>' : ''}</div>
    <h2 class="rs-headline">${a.name ? `${esc(a.name)} · ` : ''}${esc(cardName(a.card, a.card_title))}</h2>
    <p class="rs-headline-sub">${esc(a.headline)}</p>
    <div class="rs-meta"><span>기준 날짜 <b class="rs-date">${esc(fmtCut(a.cutoff))}</b></span>${dt ? `<span>자료 마지막 거래일 ${dt}</span>` : ''}</div>
    <div class="rs-counts">${tier('fact', `자료로 확인 ${a.count?.fact ?? 0}건`)}${tier('calc', `계산한 값 ${a.count?.calc ?? 0}건`)}${tier('estimate', `추정·가정 ${a.count?.estimate ?? 0}건`)}</div>
  </section>

  ${a.edi ? ediGlance(a) : ''}

  <section class="rs-keys${(a.items || []).length > (a.key || []).length ? ' has-all' : ''}" style="display:flex;flex-direction:column;gap:10px"><h3 style="font-size:17px">핵심 숫자</h3>
    <ul class="rs-lines rs-keylist">${(a.key || []).map((it, i) => line(it, `k${i}`)).join('')}</ul>
    ${(a.items || []).length > (a.key || []).length ? `<details class="rs-fold"><summary>숫자 ${a.items.length}개 모두 보기</summary><div><ul class="rs-lines">${a.items.map((it, i) => line(it, `i${i}`)).join('')}</ul></div></details>` : ''}
  </section>

  <section id="rfigs"></section>

  <section class="rs-box not"><h3><i class="ti ti-info-circle" aria-hidden="true"></i>이 결과가 아닌 것</h3><ul>${notThis.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></section>

  ${(a.unknown || []).length ? `<section class="rs-box unk"><h3><i class="ti ti-help-circle" aria-hidden="true"></i>아직 모르는 것 ${a.unknown.length}건</h3>
    <ul>${a.unknown.map((u) => `<li><b>${esc(u.node_name)}</b> — ${esc(u.text)}</li>`).join('')}</ul></section>` : ''}
  ${heldBox(a)}

  <details class="rs-fold rs-process"><summary><span>만든 과정 · ${steps.map((s) => esc(s.title)).join(' → ')}</span><span class="rs-ai-n">AI 모델 호출 <b>${esc(a.process?.model_calls ?? 0)}회</b></span></summary><div>
    <ol class="rs-strip">${steps.map((s) => `<li class="st-${esc(s.state)}"><b>${esc(s.title)}</b><span>${esc(s.text)}</span></li>`).join('')}</ol>
    ${a.process?.ai_note ? `<p class="muted" style="font-size:13px">${esc(a.process.ai_note)}</p>` : ''}</div></details>

  ${a.view === 'forecast' ? '<section id="fc" style="display:flex;flex-direction:column;gap:12px"></section>' : ''}
  ${a.relmap ? relmapView(a.relmap) : ''}
  ${(a.tables || []).length ? `<section style="display:flex;flex-direction:column;gap:10px"><h3 style="font-size:17px">자세한 표</h3>${a.tables.map(tableView).join('')}</section>` : ''}
  <section id="repairs"></section>

  ${(a.next || []).length ? `<section class="rs-next-sec" style="display:flex;flex-direction:column;gap:10px"><h3 style="font-size:17px">다음 걸음</h3><div class="rs-nexts">${a.next.map((n) => `<button class="rs-card" type="button" data-next="${esc(n.id)}" title="${esc(n.title)}"><span class="t">${esc(cardName(n.id, n.title))}</span><span class="s">이어서 묻기 <i class="ti ti-chevron-right" aria-hidden="true"></i></span></button>`).join('')}</div></section>` : ''}

  <section class="card rs-tools"><div class="card-h"><h2>확인 · 비교</h2></div>
    <div class="rs-tool"><p><b>근거 확인서</b> <span class="muted">보관 → 「근거 검증」에서 재계산</span></p>
      <div class="rs-actions">
        <button class="btn btn-v" type="button" id="dl-receipt"><i class="ti ti-download" aria-hidden="true"></i>확인서 받기</button>
        <button class="btn" type="button" id="dl-share"><i class="ti ti-share" aria-hidden="true"></i>공유용 페이지</button>
        <button class="btn" type="button" id="do-print"><i class="ti ti-printer" aria-hidden="true"></i>인쇄 · PDF</button>
      </div></div>
    <div class="rs-tool"><p><b>보고서 초안 (근거 고정)</b> <span class="muted">문장마다 [E번호] 근거 · 근거 밖 숫자·판단 문장은 자동 제외</span></p>
      <div class="rs-actions"><button class="btn btn-v" type="button" id="draft-go">초안 만들기</button><button class="btn" type="button" id="draft-copy" disabled>글로 복사</button></div>
      <div id="draft-out"></div></div>
    <div class="rs-tool"><p><b>그때 vs 지금</b> <span class="muted">기준 날짜만 바꾼 같은 질문</span></p>
      <div class="rs-actions"><input class="rs-input" style="width:auto" type="date" id="then-date" aria-label="비교할 기준 날짜"><button class="btn" type="button" id="then-go">이 날짜로 묻기</button></div></div></section>

  ${a.expert ? `<details class="rs-fold"><summary>전문가 모드에서 더 알 수 있는 것 · 막힌 단계 ${esc(a.expert.stuck ?? 0)}개</summary><div>
    <ul style="padding-left:20px">${(a.expert.hints || []).map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
    <p class="muted" style="font-size:13px">단계별 설정 변경·원문 직접 대조 → 엔진 전문가 모드 사용<br>전문가 모드: 팀 내부용 · 외부 미공개<br>이 화면: 질문 카드의 정해진 순서만 보여 주는 쉬운 화면</p></div></details>` : ''}`;

  $('#dl-receipt').onclick = () => downloadReceipt(id);
  $('#draft-go').onclick = () => draftMake(id); $('#draft-copy').onclick = draftCopy;   // 보고서 초안 · 근거 고정
  $('#dl-share').onclick = () => downloadShare(id, a.card_title);
  $('#do-print').onclick = () => { document.querySelectorAll('details.rs-fold').forEach((d) => { d.open = true; }); window.print(); };
  $('#then-go').onclick = () => {
    const d = $('#then-date').value; if (!d) { toast('비교할 날짜 선택 필요'); return; }
    sessionStorage.setItem(KEY('thenFrom'), JSON.stringify({ id, card: a.card, company: a.company }));   // 새 답에서 「나란히 보기」로 이어 줌 (D3)
    api('/api/learn/mark', { method: 'POST', body: { task: 'then' } }).catch(() => {});
    runCard(a.card, { company: a.company, cutoff: `${d}T16:00:00+09:00` });
  };
  const from = (() => { try { return JSON.parse(sessionStorage.getItem(KEY('thenFrom')) || 'null'); } catch (e) { return null; } })();
  if (from && from.id !== id && from.card === a.card && from.company === a.company) {
    view().insertAdjacentHTML('afterbegin', `<p class="rs-actions"><a class="btn btn-v" href="#/compare/${esc(from.id)}/${esc(id)}"><i class="ti ti-columns" aria-hidden="true"></i>그때 답과 나란히 보기</a></p>`);
  }
  view().onclick = (e) => {
    const ev = e.target.closest('[data-ev]'); if (ev) { openEvidence(ev.dataset.ev); return; }
    const nx = e.target.closest('[data-next]'); if (nx) runCard(nx.dataset.next, { company: a.company, cutoff: a.cutoff || '' });
  };
  const pr = $('.rs-process'); if (pr) pr.addEventListener('toggle', () => { if (pr.open) api('/api/learn/mark', { method: 'POST', body: { task: 'strip' } }).catch(() => {}); }, { once: true });
  if (a.view === 'forecast') { if (a.forecast) forecastView(a.forecast, a); else crowdOnly(a); }
  loadRepairs(id);
  if (window.RFig) window.RFig.render(a, id, $('#rfigs')); else $('#rfigs')?.remove();   // v0.39.12 그림으로 보기
  if (a.status === 'partial' && !Array.isArray(a.held)) loadHeld(id);
}
/* v0.41 「한눈에 보기」 (PM 2026-11-19): 주가 선반영 햇수(EDI) 답 맨 위 요약 상자.
   엔진 a.edi(가장 최근 월말 행)와 「실적 반영일 사이 구간 기록」 표 값을 그대로 옮겨 그림만 쉽게 — 새 계산은 비율(주가÷V, 엔진 답의 「배」와 같은 값)뿐. 판단 없음.
   되돌리기: 이 함수를 부르는 한 줄(${a.edi ? ediGlance(a) : ''})만 지우면 예전 화면 그대로. */
function ediGlance(a) {
  try {
    const e = a.edi || {}, S = e.series || [], L = S[S.length - 1];
    if (!L || !(L.P > 0)) return '';
    const ms = (e.methods || []).filter((m) => m.key !== 'book' && Number(L['V_' + m.key]) > 0);
    if (!ms.length) return '';
    const won = (v) => `${(Math.round(v / 1000) / 10).toLocaleString('ko-KR')}만 원`;
    const P = Number(L.P), Vs = ms.map((m) => Number(L['V_' + m.key])), Es = ms.map((m) => Number(L['EDI_' + m.key]));
    const pct = Vs.map((v) => Math.round((P / v) * 100)), vlo = Math.min(...Vs), vhi = Math.max(...Vs);
    const plo = Math.min(...pct), phi = Math.max(...pct), elo = Math.min(...Es), ehi = Math.max(...Es);
    const rng = (x, y, f) => (f(x) === f(y) ? f(x) : `${f(x)}~${f(y)}`);
    const yr = (v) => Math.abs(v).toFixed(1);
    // ① 주가 vs 가치 막대 (같은 자)
    const top = Math.max(P, vhi), w = (v) => `${Math.max(2, (v / top) * 100).toFixed(1)}%`;
    // ② EDI 눈금 (0 가운데)
    const lim = Math.max(10, Math.ceil(Math.max(...Es.map(Math.abs)))), X = (v) => 20 + ((v + lim) / (2 * lim)) * 580;
    const dir = ehi < 0 ? `지금 실적만으로도 <b>실적이 주가보다 약 ${rng(Math.abs(ehi), Math.abs(elo), yr)}년 앞서</b> 있다는 뜻이에요.`
      : elo > 0 ? `<b>주가가 지금 실적보다 약 ${rng(elo, ehi, yr)}년치 앞서</b> 있다는 뜻이에요.`
        : '가정에 따라 주가가 앞서기도, 실적이 앞서기도 해서 방향이 갈려요.';
    const marks = ms.map((m, i) => `<circle cx="${X(Es[i]).toFixed(1)}" cy="28" r="${i ? 6 : 8}" class="eg-dot${i ? ' sub' : ''}"><title>${esc(m.label)}: ${Es[i].toFixed(1)}년</title></circle>`
      + `<text x="${X(Es[i]).toFixed(1)}" y="${i ? 52 : 12}" text-anchor="middle" class="eg-t${i ? '' : ' b'}">${Es[i] > 0 ? '+' : ''}${Es[i].toFixed(1)}년</text>`).join('');
    // ③ 구간 색 띠 (엔진 표 「실적 반영일 사이 구간 기록」)
    const T = (a.tables || []).find((t) => (t.cols || []).includes('국면') && (t.cols || []).includes('EDI 끝'));
    let strip = '', last = '';
    if (T && (T.rows || []).length) {
      const c = (n) => T.cols.indexOf(n), rows = T.rows.slice(-12);
      const days = (r) => Math.max(1, (new Date(r[c('끝')]) - new Date(r[c('시작')])) / 864e5);
      const cls = (r) => { const nm = String(r[c('국면')]); if (nm.includes('진행')) return 'now'; const d = Number(r[c('EDI 끝')]) - Number(r[c('EDI 시작')]); return Math.abs(d) < 1 ? 'flat' : (d > 0 ? 'up' : 'down'); };
      strip = `<div class="eg-strip">${rows.map((r) => `<div class="eg-seg ${cls(r)}" style="flex:${days(r).toFixed(0)}" title="${esc(r[c('시작')])} ~ ${esc(r[c('끝')])} · 주가 ${esc(r[c('주가 변화')])} · EDI ${esc(r[c('EDI 시작')])} → ${esc(r[c('EDI 끝')])}년 · ${esc(r[c('국면')])}"></div>`).join('')}</div>
        <div class="eg-ends"><span>${esc(rows[0][c('시작')])}</span><span>${esc(rows[rows.length - 1][c('끝')])}</span></div>
        <div class="eg-leg"><span><i class="up"></i>주가가 더 앞서 감 (햇수 ↑)</span><span><i class="down"></i>실적이 더 앞서 감 (햇수 ↓)</span><span><i class="flat"></i>변화 작음 (1년 미만)</span><span><i class="now"></i>진행 중</span></div>`;
      const r = rows[rows.length - 1];
      last = `<p class="eg-note">${String(r[c('국면')]).includes('진행') ? `${esc(r[c('시작')])} 실적 반영 이후` : `최근 구간(${esc(r[c('시작')])} ~ ${esc(r[c('끝')])})에`} 주가 <b>${esc(r[c('주가 변화')])}</b>, 햇수 ${esc(r[c('EDI 시작')])} → <b>${esc(r[c('EDI 끝')])}년</b>. 막대에 마우스를 올리면 구간별 값이 보여요.</p>`;
    }
    return `<section class="card eg" aria-label="한눈에 보기">
      <p class="eg-k">한눈에 보기 · <span class="rs-date">${esc(L.date)}</span> 종가 기준</p>
      <p class="eg-h">지금 주가는 실적이 받치는 가치의 <b>${rng(plo, phi, (v) => v)}%</b> 수준이에요</p>
      <div class="eg-sub">① 주가와 실적이 받치는 가치(V)</div>
      <div class="eg-bars"><span>주가</span><div><i class="p" style="width:${w(P)}"></i><b>${won(P)}</b></div>
        <span>가치 V <small>(가정 ${ms.length}가지)</small></span><div><i class="v" style="width:${w(vlo)}"></i>${vhi > vlo ? `<i class="v2" style="width:${(((vhi - vlo) / top) * 100).toFixed(1)}%"></i>` : ''}<b>${rng(vlo, vhi, won).replace('만 원~', '만~')}</b></div></div>
      <div class="eg-sub">② 햇수로 바꾸면 (EDI)</div>
      <svg viewBox="0 0 620 64" class="eg-scale" role="img" aria-label="EDI 눈금: 0 왼쪽은 실적이 앞섬, 오른쪽은 주가가 앞섬">
        <rect x="20" y="22" width="290" height="12" rx="6" class="eg-l"/><rect x="310" y="22" width="290" height="12" rx="6" class="eg-r"/>
        <line x1="310" y1="16" x2="310" y2="40" class="eg-z"/>${marks}
        <text x="20" y="62" class="eg-t">← 실적이 주가보다 앞섬</text><text x="310" y="62" text-anchor="middle" class="eg-t">0 = 맞음</text><text x="600" y="62" text-anchor="end" class="eg-t">주가가 실적보다 앞섬 →</text></svg>
      <p class="eg-note">${dir} 자기자본비용·성장률 가정에 따라 크게 달라지는 계산값이며, 「싸다·비싸다」 판단이 아니에요.</p>
      ${strip ? `<div class="eg-sub">③ 지난 흐름 (실적 반영일 사이 구간)</div>${strip}${last}` : ''}
    </section>`;
  } catch (err) { return ''; }   // 요약 상자가 실패해도 답 화면은 그대로
}
/* 보류된 단계 상자: 엔진 v0.37부터 답 카드에 held 칸(단계 이름·상태·사유 text)이 옴 → 글자 그대로 바로 표시.
   held 칸이 없는 엔진(v0.36)에서 일부 보류(partial)면 상자만 그리고 loadHeld가 실행 기록에서 채움 */
function heldBox(a) {
  const head = '<h3><i class="ti ti-player-pause" aria-hidden="true"></i>보류된 단계</h3>';
  if (Array.isArray(a.held)) {
    if (!a.held.length) return '';
    return `<section class="rs-box unk" id="held">${head}<ul>${a.held.map((n) => `<li><b>${esc(n.node_name || STEP[(n.node_type || '')[0]] || '단계')} <span class="num">${esc(n.node_type)}</span></b> · ${esc(ST[n.status] || n.status)}${n.text ? ` — ${esc(n.text)}` : ''}</li>`).join('')}</ul></section>`;
  }
  return a.status === 'partial' ? `<section class="rs-box unk" id="held">${head}<p class="muted">실행 기록 불러오는 중</p></section>` : '';
}
/* 일부 보류(partial) 답, held 칸 없는 엔진: 실행 기록(/api/runs/{id})의 단계 사유를 글자 그대로 보여 줌 */
async function loadHeld(id) {
  const box = $('#held'); if (!box) return;
  let r;
  try { r = await api(`/api/runs/${encodeURIComponent(id)}`); } catch (e) { box.querySelector('p').outerHTML = errBox(e); return; }
  if (!document.body.contains(box)) return;
  const held = (r.nodes || []).filter((n) => !['succeeded', 'skipped'].includes(n.status));
  box.querySelector('p').outerHTML = held.length
    ? `<ul>${held.map((n) => `<li><b>${esc(STEP[(n.node_type || '')[0]] || '단계')} <span class="num">${esc(n.node_type)}</span></b> · ${esc(ST[n.status] || n.status)}${n.reason ? ` — ${esc(n.reason)}` : ''}</li>`).join('')}</ul>`
    : '<p class="muted">실행 기록에 보류 단계 없음</p>';
}
function line(it, key) {
  return `<li class="rs-line">${tier(it.tier, it.tier_label)}
    <div><div class="lbl">${esc(it.label)}</div>${pretty(it.text)}<div class="node">${esc(it.node_name || '')}</div></div>
    <button class="rs-ev" type="button" data-ev="${key}" aria-controls="ai" aria-label="${esc(it.label)} 근거 보기">근거 ›</button></li>`;
}
function tableView(t) {
  return `<details class="rs-fold"><summary>${esc(t.title)}</summary><div>
    ${t.hint ? `<p class="muted" style="font-size:13px">ⓘ ${esc(t.hint)}</p>` : ''}
    <div class="rs-tbl"><table><thead><tr>${t.cols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${t.rows.map((r) => `<tr>${r.map((v) => `<td${typeof v === 'number' ? ' class="n"' : ''}>${cell(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${t.node_name ? `<p class="muted" style="font-size:12px">계산한 단계: ${esc(t.node_name)}</p>` : ''}</div></details>`;
}

/* 근거 서랍 (B6): 사이트 공통 오른쪽 패널(#ai)에 그 줄의 근거를 채우고 연다 */
function openEvidence(key) {
  const a = A; if (!a) return;
  const it = key[0] === 'k' ? a.key[+key.slice(1)] : a.items[+key.slice(1)];
  if (!it) return;
  const src = it.source;
  const srcHtml = !src ? '연결된 원문 없음'
    : typeof src === 'object' ? (src.url ? cell(src) : esc(JSON.stringify(src)))
    : safeUrl(src) ? `<a href="${esc(safeUrl(src))}" target="_blank" rel="noopener noreferrer">원문 열기</a>` : esc(src);
  $('#evidence').innerHTML = `
    <h3 style="font-size:16px">${esc(it.label)}</h3>
    <div>${tier(it.tier, it.tier_label)}</div>
    <div>${pretty(it.text)}</div>
    <dl class="rs-kv">
      <dt>값 종류</dt><dd>${esc(it.kind_label)} <span class="num muted">${esc(it.kind)}</span></dd>
      <dt>계산 방법</dt><dd>${esc(it.formula || '—')}</dd>
      <dt>계산한 단계</dt><dd>${esc(it.node_name || '—')} <span class="num muted">${esc(it.node_type || '')}</span></dd>
      <dt>원문</dt><dd>${srcHtml}</dd>
      <dt>기준 날짜</dt><dd class="rs-date">${esc(fmtCut(a.cutoff))}</dd>
    </dl>
    <h3 style="font-size:15px">출처근거 (이 답이 쓴 자료)</h3>
    <p class="muted" style="font-size:13px">지문(해시): 자료가 한 글자만 바뀌어도 달라지는 값</p>
    ${(a.sources || []).map((s) => `<div class="card"><b>${esc(s.what)}</b><div class="muted" style="font-size:12px">등급 ${esc(s.grade)} · 사본 ${esc(s.snapshot)}</div><div class="rs-hash">${esc(s.sha256)}</div></div>`).join('')}`;
  setAi(true);
  $('#ai').focus?.();
  api('/api/learn/mark', { method: 'POST', body: { task: 'evidence' } }).catch(() => {});
}

/* 고쳐서 다시 실행 (B12): 사람이 고른 것만, 자동 적용 없음 */
async function loadRepairs(id) {
  const el = $('#repairs'); if (!el) return;
  let r; try { r = await api(`/api/easy/repairs/${encodeURIComponent(id)}`); } catch (e) { return; }
  const ps = r.proposals || [];
  if (!ps.length) return;
  el.innerHTML = `<div class="card"><div class="card-h"><h2>막힌 단계 수정</h2></div>
    <p class="muted" style="font-size:14px;margin-bottom:12px">엔진 제안 · 자동 적용 없음 · 고른 것만 새로 실행, 원래 답 유지</p>
    ${ps.map((p) => `<label style="display:flex;gap:8px;align-items:flex-start;margin-bottom:8px"><input type="checkbox" value="${esc(p.id)}"><span>${esc(p.title || p.text || p.label || p.id)}${p.why ? ` <span class="muted">${esc(p.why)}</span>` : ''}</span></label>`).join('')}
    <button class="btn btn-v" type="button" id="rp-go">고른 방법으로 다시 실행</button></div>`;
  $('#rp-go').onclick = async () => {
    const ids = [...el.querySelectorAll('input:checked')].map((x) => x.value);
    if (!ids.length) { toast('고칠 방법 1개 이상 선택 필요'); return; }
    try { const x = await api('/api/easy/repair', { method: 'POST', body: { run_id: id, ids } }); location.hash = `#/run/${x.id}`; } catch (e) { el.insertAdjacentHTML('beforeend', errBox(e)); }
  };
}

/* 내려받기 (D1 확인서 · D6 공유용 페이지) */
function saveBlob(blob, name) { const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000); }
async function downloadReceipt(id) {
  try {
    const text = await (await api(`/api/easy/receipt/${encodeURIComponent(id)}`, { raw: true })).text();
    let rid = id; try { rid = JSON.parse(text).receipt_id || id; } catch (e) { /* 그대로 */ }
    saveBlob(new Blob([text], { type: 'application/json' }), `근거확인서_${String(rid).slice(0, 8)}.json`);
  } catch (e) { toast(e.message); }
}
async function downloadShare(id, q) {
  try { const r = await api(`/api/share/${encodeURIComponent(id)}?${qs({ q })}`, { raw: true }); saveBlob(await r.blob(), `모두의리서치_공유_${String(id).slice(0, 8)}.html`); }
  catch (e) { toast(`공유용 페이지 받기 실패: ${e.message}`); }
}

/* 증권사 · 모두 · 실제 (C1·C2·C3) */
const raw = (v) => { const n = Number(v); return Number.isFinite(n) ? n.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) : esc(v); };
function forecastView(f, a) {
  const keys = Object.keys(f.trends || {});
  const el = $('#fc');
  let cur = Store.get(KEY('fcTab'), keys[0]); if (!keys.includes(cur)) cur = keys[0];
  const draw = () => {
    const t = f.trends[cur]; if (!t) { el.innerHTML = ''; return; }
    const all = (t.series || []).flatMap((s) => [Number(s.min), Number(s.max)]).filter(Number.isFinite);
    const lo = Math.min(...all); const hi = Math.max(...all);
    const w = (v) => (hi > lo ? ((Number(v) - lo) / (hi - lo)) * 100 : 50);
    const rv = t.revisions || {};
    /* 엔진 v0.37 forecast.unit: '백만원'이면 다른 금액처럼 조 원으로(반올림 없음). 칸이 없거나 다른 단위면 엔진 값 그대로 */
    const mn = String(f.unit || '').replace(/\s/g, '') === '백만원';
    const fv = mn ? jo : raw;
    el.innerHTML = `<h3 style="font-size:17px">증권사 · 모두 · 실제</h3>
      <div class="seg" role="tablist" aria-label="연도와 항목" style="align-self:flex-start;flex-wrap:wrap">${keys.map((k) => `<button role="tab" aria-pressed="${k === cur}" aria-selected="${k === cur}" data-fc="${esc(k)}">${esc(f.trends[k].fiscal_year)} ${esc(f.trends[k].metric_label)}</button>`).join('')}</div>
      <div class="card" style="display:flex;flex-direction:column;gap:12px">
        <p><b>증권사 집계 추이</b> <span class="chip">컨센서스 아님</span> 증권사별 전망을 날짜순으로 모은 기록</p>
        ${f.notice ? `<div class="rs-box caution">ⓘ ${esc(f.notice)}</div>` : ''}
        ${t.latest && t.latest.n < (t.min_reports || 3) ? '<div class="rs-box caution">ⓘ 증권사 3곳 미만 — 추이로 보지 마세요</div>' : ''}
        <dl class="rs-kv"><dt>최근 <span class="rs-date">${esc(t.latest?.date)}</span></dt><dd>중앙값 ${fv(t.latest?.median)} · 범위 ${fv(t.latest?.min)} ~ ${fv(t.latest?.max)} · ${esc(t.latest?.n)}곳</dd>
          <dt>처음 <span class="rs-date">${esc(t.first?.date)}</span></dt><dd>중앙값 ${fv(t.first?.median)} · ${esc(t.first?.n)}곳</dd>
          <dt>중앙값 변화</dt><dd>${esc(t.median_move_pct)}%</dd>
          <dt>전망 수정</dt><dd>올림 ${(rv.up || []).length}곳 · 그대로 ${(rv.flat || []).length}곳 · 내림 ${(rv.down || []).length}곳</dd></dl>
        <div class="rs-fc" aria-label="날짜별 증권사 전망 범위와 중앙값">${(t.series || []).map((s) => `<div class="rs-fc-row"><span class="rs-date">${esc(s.date)}</span>
          <span class="rs-fc-track"><span class="rs-fc-range" style="left:${w(s.min)}%;width:${Math.max(w(s.max) - w(s.min), 1)}%"></span><span class="rs-fc-med" style="left:${w(s.median)}%"></span></span>
          <span class="v num">${fv(s.median)} · ${esc(s.n)}곳${s.thin ? ' <span class="muted">(3곳 미만)</span>' : ''}</span></div>`).join('')}</div>
        <p class="muted" style="font-size:12px">${mn ? '숫자: 엔진 단위 백만 원 → 조 원으로 표시(엔진 원래 값은 마우스 올림)' : `숫자: 엔진 값 그대로(${f.unit ? `단위 ${esc(f.unit)}` : '단위 정보 없음'})`} · 막대: 그날 최솟값~최댓값 · 진한 선: 중앙값</p>
      </div>
      ${(f.versus_actual || []).length ? `<div class="card"><div class="card-h"><h2>실제와 견주기</h2></div>${quartersView(f.versus_actual)}</div>` : ''}
      ${f.quarters ? `<div class="card"><div class="card-h"><h2>분기 전망 성적표</h2></div>${quartersView(f.quarters)}</div>` : ''}
      <div class="card" id="crowd"><p class="muted">모두의 가정을 불러오는 중…</p></div>`;
    el.querySelectorAll('[data-fc]').forEach((b) => { b.onclick = () => { cur = b.dataset.fc; Store.set(KEY('fcTab'), cur); draw(); }; });
    if (window.RFig) { try { window.RFig.forecast(el.querySelector('.rs-fc'), t, f, a); } catch (e) { /* 그림 실패해도 표는 그대로 */ } }   // v0.39.12
    crowdView(a.company, t.fiscal_year, t.metric, t.metric_label);
  };
  draw();
}
/* 증권사 전망(forecast)이 보류된 답: 모두의 가정(C2)은 따로 동작하므로 기준 날짜 연도로 따로 보여 줌 */
function crowdOnly(a) {
  const el = $('#fc'); if (!el) return;
  const fy = Number(String(a.cutoff || new Date().toISOString()).slice(0, 4));
  const ms = [['revenue', '매출액'], ['operatingProfit', '영업이익']];
  let cur = Store.get(KEY('crowdM')) || 'revenue';
  if (!ms.some(([m]) => m === cur)) cur = 'revenue';
  const draw = () => {
    el.innerHTML = `<h3 style="font-size:17px">모두의 가정</h3>
      <div class="rs-box caution">ⓘ 증권사 전망 없음 · 엔진 보류(「보류된 단계」) · 모두의 가정만 표시</div>
      <div class="seg" role="tablist" aria-label="항목" style="align-self:flex-start">${ms.map(([m, l]) => `<button role="tab" aria-pressed="${m === cur}" aria-selected="${m === cur}" data-cm="${m}">${fy} ${l}</button>`).join('')}</div>
      <div class="card" id="crowd"><p class="muted">모두의 가정을 불러오는 중…</p></div>`;
    el.querySelectorAll('[data-cm]').forEach((b) => { b.onclick = () => { cur = b.dataset.cm; Store.set(KEY('crowdM'), cur); draw(); }; });
    crowdView(a.company, fy, cur, ms.find(([m]) => m === cur)[1]);
  };
  draw();
}
function quartersView(q) {
  const rows = Array.isArray(q) ? q : (q.rows || []);
  if (!rows.length) return '<p class="muted">채점된 분기 없음</p>';
  const cols = Object.keys(rows[0]);
  return `<div class="rs-tbl"><table><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td>${cell(r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
/* 엔진 칸 이름이 _mn(백만 원)인 값만 조 원으로 바꿔 보임. 소수 6자리까지라 반올림 없음, 엔진 원래 값은 title에 */
function jo(v) {
  const n = Number(v);
  if (v == null || v === '' || !Number.isFinite(n)) return esc(v ?? '—');
  return `<span class="num" title="엔진 값 ${esc(v)} (백만 원)">${(n / 1e6).toLocaleString('ko-KR', { maximumFractionDigits: 6 })}조 원</span>`;
}
async function crowdView(ticker, fy, metric, label) {   // C2: 내 가정 전에는 잠김, 5명 이상일 때 중앙값·가운데 절반만
  const el = $('#crowd'); if (!el) return;
  let c; try { c = await api(`/api/crowd/${encodeURIComponent(ticker)}/${encodeURIComponent(fy)}/${encodeURIComponent(metric)}`); } catch (e) { el.innerHTML = errBox(e); return; }
  const st = c.stats || c;   // 잠김: n만 · 열림: stats{n, shown, min_n, …}
  const pick = (k) => (st[k] != null ? st[k] : c[k]);
  el.innerHTML = `<div class="card-h"><h2>모두의 가정 · ${esc(fy)} ${esc(c.metric_label || label)}</h2></div>
    <p class="muted" style="font-size:14px;margin-bottom:10px">${esc(c.rule)}</p>
    ${c.unlocked ? `<dl class="rs-kv" style="margin-bottom:10px">
        ${c.mine ? `<dt>내 가정</dt><dd>${jo(c.mine.value_mn)} · <span class="rs-date">${esc(c.mine.period)}</span> 적음</dd>` : ''}
        <dt>모인 사람</dt><dd>${esc(pick('n') ?? 0)}명${st.shown === false ? ` · ${esc(pick('min_n') ?? c.min_n)}명 이상일 때 분포 공개` : ''}</dd>
        ${pick('median') != null ? `<dt>중앙값</dt><dd>${esc(pick('median'))}</dd>` : ''}
        ${pick('q1') != null ? `<dt>가운데 절반</dt><dd>${esc(pick('q1'))} ~ ${esc(pick('q3'))}</dd>` : ''}</dl>`
      : `<p style="margin-bottom:10px">지금 ${esc(c.n ?? 0)}명 참여 · 내 가정을 적으면 분포 공개</p>`}
    <form class="rs-actions" id="crowd-f"><label class="rs-field">내 가정 (조 원)<input class="rs-input" name="v" type="number" step="0.1" min="0" required></label><button class="btn" style="align-self:flex-end">적기</button></form>`;
  $('#crowd-f').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/crowd/submit', { method: 'POST', body: { ticker, fiscal_year: fy, metric, value_jo: Number(e.target.v.value) } }); toast('저장 완료'); crowdView(ticker, fy, metric, label); }
    catch (err) { el.insertAdjacentHTML('beforeend', errBox(err)); }
  };
}
function relmapView(r) {   // C4: 「인과 아님」을 함께
  return `<section style="display:flex;flex-direction:column;gap:10px"><h3 style="font-size:17px">함께 움직인 기록</h3>
    <div class="rs-box caution">ⓘ ${esc(r.notice)}</div>
    <p class="muted" style="font-size:13px">기간 ${esc(r.months?.from)} ~ ${esc(r.months?.to)} (${esc(r.months?.n)}개월)</p>
    <div class="rs-tbl"><table><thead><tr><th>함께 본 값</th><th>판정</th><th>상관</th><th>시차(개월)</th><th>표본</th><th>앞뒤 절반</th><th>표본 밖 점검</th></tr></thead>
    <tbody>${(r.rows || []).map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.grade_label)}</td><td class="n">${Number(x.r).toFixed(2)}</td><td class="n">${esc(x.lag)}</td><td class="n">${esc(x.n)}</td><td>${x.halves?.stable ? '일관' : '흔들림'}</td><td>${x.oos ? (x.oos.passed ? '통과' : '미통과') : '—'}</td></tr>`).join('')}</tbody></table></div></section>`;
}

/* ---------- 8. 공시 반응 사전 (C5) ---------- */
async function viewReaction() {
  crumbs(3); tab('');
  view().innerHTML = `<section class="rs-head"><h2>${esc(CARD.reaction)}</h2><p>${esc(S.company.name)} · 기준 ${esc(cutoff() || '지금')}</p></section><div id="rx" class="rs-view"><div class="rs-empty">불러오는 중…</div></div>`;
  let rec; let dic;
  try { [rec, dic] = await Promise.all([api(`/api/reaction/recent?${qs({ company: S.company.ticker, days: 60, cutoff: cutoff() })}`), api(`/api/reaction/dictionary?${qs({ cutoff: cutoff() })}`)]); }
  catch (e) { $('#rx').innerHTML = errBox(e); return; }
  const pct = (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${Number(v).toFixed(2)}%`);
  $('#rx').innerHTML = `<div class="rs-box not"><h3><i class="ti ti-info-circle" aria-hidden="true"></i>이 결과가 아닌 것</h3><p>${esc(rec.notice)}</p></div>
    <section style="display:flex;flex-direction:column;gap:10px"><h3 style="font-size:17px">최근 ${esc(rec.days)}일 공시와 과거 반응</h3>
      <div class="rs-tbl"><table><thead><tr><th>날짜</th><th>공시</th><th>종류</th><th>과거 반응</th><th>이번 이틀</th><th>이번 5일</th><th></th></tr></thead><tbody>
      ${(rec.rows || []).map((r) => `<tr><td class="rs-date">${esc(r.date)}</td><td>${esc(r.title)}</td><td>${esc(r.group_label)}</td><td>${esc(r.verdict_label)}<div class="muted" style="font-size:12px">${esc(r.plain)}</div></td><td class="n">${pct(r.actual_first)}</td><td class="n">${pct(r.actual_drift5)}</td><td>${cell({ text: '원문', url: r.url })}</td></tr>`).join('')}
      </tbody></table></div><p class="muted" style="font-size:12px">이번 반응은 시장 대비 % (엔진 값을 소수 둘째 자리로 표시). 자료 마지막 날 <span class="rs-date">${esc(rec.last_usable_date)}</span></p></section>
    <section class="card"><div class="card-h"><h2>공시 제목별 과거 반응</h2></div>
      <form class="rs-actions" id="jf"><input class="rs-input" name="t" required placeholder="예: 자기주식취득결정" style="flex:1;min-width:200px" aria-label="공시 제목"><button class="btn btn-v">과거 반응 보기</button></form><div id="jr" style="margin-top:12px"></div></section>
    <details class="rs-fold"><summary>종류별 전체 표 (${esc(dic.table?.length)}종)</summary><div>
      <p class="muted" style="font-size:13px">공시 ${esc(dic.n_disclosures)}건 · 사건 ${esc(dic.n_events)}건 · 비교 기준 ${esc(dic.rules?.benchmark_label)}</p>
      <div class="rs-tbl"><table><thead><tr><th>종류</th><th>과거 반응</th><th>풀이</th></tr></thead><tbody>${(dic.table || []).map((t) => `<tr><td>${esc(t.label)}</td><td>${esc(t.verdict_label)}</td><td>${esc(t.line)}</td></tr>`).join('')}</tbody></table></div>
      ${(dic.notes || []).length ? `<ul class="muted" style="font-size:13px;padding-left:20px">${dic.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</div></details>
    <div class="rs-ai"><span>AI 모델 호출</span><span class="n">${esc(dic.model_calls ?? 0)}회</span></div>`;
  $('#jf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const j = await api('/api/reaction/judge', { method: 'POST', body: { title: e.target.t.value, company: S.company.ticker, cutoff: cutoff() } });
      $('#jr').innerHTML = `<div class="rs-box not"><p><b>${esc(j.group_label)}</b> · ${esc(j.verdict_label)} <span class="muted">${esc(j.plain)}</span></p><p>${esc(j.line)}</p>${(j.cautions || []).map((c) => `<p class="muted">ⓘ ${esc(c)}</p>`).join('')}<p class="muted" style="font-size:13px">${esc(j.notice)}</p></div>`;
    } catch (err) { $('#jr').innerHTML = errBox(err); }
  };
}

/* ---------- 9. 관심 체온계 (C6) ---------- */
async function viewAttention() {
  crumbs(3); tab('');
  view().innerHTML = `<section class="rs-head"><h2>${esc(CARD.attention)}</h2><p>${esc(S.company.name)} · 기준 ${esc(cutoff() || '지금')}</p></section><div id="at" class="rs-view"><div class="rs-empty">불러오는 중…</div></div>`;
  let t; try { t = await api(`/api/attention/thermo?${qs({ company: S.company.ticker, cutoff: cutoff() })}`); } catch (e) { $('#at').innerHTML = errBox(e); return; }
  const L = t.latest || {}; const ch = L.channels || {};
  const n0 = (v) => (v == null ? '—' : Math.round(v).toLocaleString('ko-KR'));
  const x2 = (v) => (v == null ? '—' : `${Number(v).toFixed(2)}배`);
  $('#at').innerHTML = `<div class="card" style="display:flex;flex-direction:column;gap:12px"><p class="rs-headline" style="font-size:var(--fs-lg)">${esc(t.head)}</p>
      <dl class="rs-kv"><dt>날짜</dt><dd class="rs-date">${esc(L.date)}</dd><dt>하루 새 글(추정)</dt><dd>${n0(L.posts)}건 — 블로그 ${n0(ch.naver_blog?.new)} · 카페 ${n0(ch.naver_cafe?.new)} · 뉴스 ${n0(ch.naver_news?.new)}</dd>
      <dt>이 회사 평소 대비</dt><dd>${x2(L.own_multiple)}</dd><dt>시장 감안 배수</dt><dd>${x2(L.adj_multiple)}</dd><dt>거래량 배수</dt><dd>${x2(L.volume_multiple)}</dd></dl></div>
    <div class="card"><div class="card-h"><h2>과거 검색량 (데이터랩)</h2></div>${t.search?.available ? `<p>${esc(t.search.line)}</p>` : '<p class="muted">검색량 자료 없음 · 데이터랩 연결 후 표시</p>'}</div>
    ${t.relation?.line ? `<div class="rs-box caution">ⓘ ${esc(t.relation.line)}</div>` : ''}
    <div class="rs-box not"><h3><i class="ti ti-info-circle" aria-hidden="true"></i>이 결과가 아닌 것</h3><p>${esc(t.notice)}</p>${(t.notes || []).length ? `<ul>${t.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</div>
    <div class="rs-ai"><span>AI 모델 호출</span><span class="n">${esc(t.model_calls ?? 0)}회</span></div>`;
}

/* ---------- 10. 근거 검증 (D2): 확인서 JSON 또는 공유용 .html ---------- */
function vfAgo(iso) {   // v0.39.39 「오늘 저녁 7:23」 「어제 오후 5:03」 「3일 전」처럼 사람 말로
  const d = new Date(iso); if (isNaN(d)) return '';
  const k = new Date(d.getTime() + 9 * 3600 * 1000), now = new Date(Date.now() + 9 * 3600 * 1000);
  const day = (x) => Math.floor(x.getTime() / 86400000), gap = day(now) - day(k);
  const h = k.getUTCHours(), m = String(k.getUTCMinutes()).padStart(2, '0');
  const t = `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${m}`;
  if (gap <= 0) return `오늘 ${t}`;
  if (gap === 1) return `어제 ${t}`;
  if (gap < 7) return `${gap}일 전`;
  return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일`;
}
function vfCard(x, done) {
  const d = done[x.id];
  const state = d ? (d.ok ? `<span class="vf-st ok">✓ 똑같이 나왔어요 · ${esc(vfAgo(d.at))}</span>` : `<span class="vf-st ng">! 다르게 나왔어요 · ${esc(vfAgo(d.at))}</span>`)
    : '<span class="vf-st no">아직 확인 안 함</span>';
  const P = vfParse(x.head, x.title, x.keys);
  const head = x.head ? esc(P.sub || '') : '<span class="vf-load">답 내용을 불러오는 중…</span>';
  return `<li class="vf-card" data-cid="${esc(x.id)}">
    <div class="vf-co">${esc(x.name || '회사')}</div>
    <div class="vf-main"><b class="vf-q">${esc(P.q)}</b><p class="vf-head" data-keep-lines>${head}</p>
      <small>${esc(vfAgo(x.at))}에 본 답 · 자료 기준 ${esc(x.cutoff ? fmtCut(x.cutoff) : '그때')}</small></div>
    <div class="vf-act">${state}<button class="btn vf-go" type="button" data-vid="${esc(x.id)}" data-vname="${esc(`${x.name} · ${x.title}`)}"><i class="ti ti-refresh" aria-hidden="true"></i>다시 계산해 보기</button></div>
    <div class="vf-out" hidden aria-live="polite"></div></li>`;
}
function viewVerify() {   // v0.39.39 쉽게 다시 짬(PM 2026-11-17): 질문 하나 → 내 답 카드(무슨 답이었는지 보이게) → 버튼 하나 → 결과는 그 카드 바로 아래
  crumbs(-1); tab('#/verify');
  const recent = Store.get(KEY('recent'), []).slice(0, 5);
  const done = Store.get(KEY('vfDone'), {});
  const how = '<b>어떻게 확인하나요?</b><br>버튼을 누르면 <b>앱(내 PC에서 도는 계산 엔진)</b>이 아래를 자동으로 해요.<br>① 그때 쓴 <b>같은 원문·같은 기준일·같은 계산 규칙</b>을 그대로 가져와요.<br>② 처음부터 다시 계산해요. AI는 쓰지 않아요.<br>③ 단계마다 그때 결과와 지금 결과를 비교해요.<br><br>모두 같으면 「똑같이 나왔어요」, 하나라도 다르면 이유와 할 일을 알려 드려요.';
  view().innerHTML = `<section class="rs-head vf-hero" data-keep-lines><h2>이 답, 지금 다시 계산해도 똑같이 나올까요?</h2>
      <p>버튼만 누르면 <b>앱이</b> 그때와 같은 자료로 처음부터 다시 계산해요. 직접 계산할 건 없어요. 결과만 보시면 돼요. ${qTip(how, '확인 방법 자세히')}</p>
      <ol class="vf-pic" aria-label="이 화면이 하는 일">
        <li><span class="vf-pi a">📄</span><b>그때 받은 답</b><small>예) 영업이익 12.2조</small></li>
        <li class="arr" aria-hidden="true">→</li>
        <li><span class="vf-pi b">🔁</span><b>앱이 같은 자료로 다시 계산</b><small>버튼만 누르면 · 몇 초 · AI 없이</small></li>
        <li class="arr" aria-hidden="true">→</li>
        <li><span class="vf-pi c">✓</span><b>지금도 12.2조?</b><small>같으면 믿을 수 있는 답</small></li>
      </ol>
      <div class="vf-when"><span>이럴 때 써요</span><em>남에게 보여 주기 전에</em><em>몇 달 지나 다시 볼 때</em><em>숫자가 미심쩍을 때</em></div></section>
    <section class="vf-recent"><h3>내가 최근에 본 답</h3>
      ${recent.length ? `<ul class="vf-cards">${recent.map((x) => vfCard(x, done)).join('')}</ul>`
        : `<div class="vf-empty" data-keep-lines><b>아직 확인할 답이 없어요</b><p>「질문하기」에서 답을 하나 받아 보세요. 받은 답은 여기에 자동으로 모여요.</p><a class="btn btn-v" href="#/">질문하러 가기</a></div>`}
    </section>
    <section class="vf-file2" data-keep-lines>
      <div class="vf-f-l"><h3><i class="ti ti-share" aria-hidden="true"></i>남이 보내 준 답도 확인할 수 있어요</h3>
        <p>동료가 「이 회사 영업이익 12.2조래」 하고 답을 보내 왔다면, 그 말만 믿지 말고 <b>내 앱으로 똑같이 다시 계산</b>해 보세요.</p>
        <ol class="vf-f-steps"><li><span>1</span>동료가 답 화면 아래 <b>「공유용 페이지」</b>나 <b>「확인서 받기」</b>로 파일을 내려받아요</li>
          <li><span>2</span>카톡·메일로 그 파일을 보내 줘요</li>
          <li><span>3</span>여기서 <b>「받은 파일 올리기」</b>를 누르면 끝</li></ol></div>
      <label class="vf-f-btn" for="vf"><input id="vf" type="file" accept=".json,.html,application/json,text/html">
        <i class="ti ti-upload" aria-hidden="true"></i><b>받은 파일 올리기</b><small>.html 또는 .json</small><span class="file" id="vf-name"></span></label>
      <div id="vr" class="rs-view vf-f-out" aria-live="polite"></div>
    </section>`;
  // 예전에 저장된 답(제목만 있음)은 답 내용 한 줄을 엔진에서 읽어 채움(읽기만)
  recent.filter((x) => !x.head || x.keys === undefined).forEach(async (x) => {
    let h = '', ks = '';
    try { const a = await api(`/api/easy/answer/${encodeURIComponent(x.id)}`); h = vfHeadOf(a); ks = vfKeysOf(a); } catch (e) { h = x.head || ''; }
    x.keys = ks;
    const card = view().querySelector(`[data-cid="${CSS.escape(x.id)}"]`);
    if (card) { const P = vfParse(h, x.title, ks); card.querySelector('.vf-q').textContent = P.q; card.querySelector('.vf-head').textContent = P.sub || ''; }
    if (h) { const L = Store.get(KEY('recent'), []); const it = L.find((y) => y.id === x.id); if (it) { it.head = h; it.keys = ks; Store.set(KEY('recent'), L); } }
  });
  view().querySelectorAll('[data-vid]').forEach((b) => (b.onclick = async () => {
    const card = b.closest('.vf-card'), out = card.querySelector('.vf-out');
    view().querySelectorAll('.vf-out').forEach((o) => { if (o !== out) { o.hidden = true; o.innerHTML = ''; } });
    out.hidden = false; b.disabled = true;
    out.innerHTML = '<div class="rs-empty">앱이 같은 자료로 다시 계산하는 중… (몇 초 걸려요)</div>';
    try {
      const text = await (await api(`/api/easy/receipt/${encodeURIComponent(b.dataset.vid)}`, { raw: true })).text();
      const v = await runVerify(JSON.parse(text), b.dataset.vname, out);
      if (v && v.total) {
        const D = Store.get(KEY('vfDone'), {}); D[b.dataset.vid] = { ok: !!v.ok, at: new Date().toISOString() }; Store.set(KEY('vfDone'), D);
        const st = card.querySelector('.vf-st'); st.className = `vf-st ${v.ok ? 'ok' : 'ng'}`; st.textContent = v.ok ? '✓ 똑같이 나왔어요 · 방금' : '! 다르게 나왔어요 · 방금';
      }
    } catch (err) { out.innerHTML = errBox(err); }
    b.disabled = false; b.lastChild.textContent = '한 번 더 계산하기';
    out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }));
  $('#vf').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    $('#vf-name').textContent = f.name;
    const receipt = extractReceipt(await f.text());
    if (!receipt) { $('#vr').innerHTML = '<div class="rs-err">이 파일에서 결과 확인서를 찾지 못했어요 · 모두의리서치에서 내려받은 .json 또는 공유용 .html 파일이 필요해요</div>'; return; }
    try { await runVerify(receipt, f.name, $('#vr')); } catch (err) { $('#vr').innerHTML = errBox(err); }
  };
}
function vfParse(head, title, keys) {   // 「삼성전자 — 실적은 어땠나? 자료로 확인 14건 · 계산 9건 · …」 → 질문 / 쉬운 한 줄
  const h = String(head || '');
  const m = h.match(/—\s*(.+?)\s*(자료로 확인\s*(\d+)건\s*·\s*계산\s*(\d+)건(?:\s*·\s*추정·가정\s*(\d+)건)?(?:\s*·\s*아직 모르는 것\s*(\d+)건)?)/);
  if (!m) return { q: title || '질문', sub: h };
  const [, q, , f, c, e, u] = m, bits = [];
  if (+f) bits.push(`원문에서 확인한 숫자 ${f}개`);
  if (+c) bits.push(`계산한 숫자 ${c}개`);
  if (+e) bits.push(`추정한 숫자 ${e}개`);
  if (+u) bits.push(`아직 모르는 것 ${u}개`);
  const qq = q.trim() === '조사 결과' ? (keys ? `직접 한 질문 · ${keys}` : '직접 한 질문') : q.trim();
  return { q: qq, sub: bits.length ? `답에 들어 있던 것: ${bits.join(' · ')}` : '' };
}
function vfKeysOf(a) { return ((a && a.key) || []).slice(0, 3).map((k) => k.label).filter(Boolean).join(' · '); }
function vfHeadOf(a) {   // 답 내용 한 줄: 엔진 headline, 없으면 첫 핵심 숫자
  const k = (a && a.key && a.key[0]) || null;
  const t = (a && a.headline) || (k ? `${k.label} ${String(k.text || '').replace(/<[^>]+>/g, '')}` : '');
  return String(t).replace(/\s+/g, ' ').trim().slice(0, 120);
}
async function runVerify(receipt, label, out) {   // v0.39.39 결과 넣을 곳(out)을 받음 · 결과 v를 돌려줌
  const $vr = out || $('#vr');   // v0.39.29 결과를 쉬운 말로: 판정 한 줄 → 왜 → 어떻게 하면 되나 → 단계별 ✓/✗ (지문은 맨 아래 접힘)
  $vr.innerHTML = '<div class="rs-empty">다시 계산하는 중…</div>';
  const v = await api('/api/easy/verify', { method: 'POST', body: { receipt } });
  const total = v.total || 0, matched = v.matched || 0, rows = v.rows || [];
  const oldEngine = !('snapshot_used' in v);   // v0.39.23 전 엔진: 그때 자료로 고정하지 못함
  const short = (h) => { const t = String(h ?? ''); return t.length > 16 ? `${t.slice(0, 8)}…${t.slice(-6)}` : t; };
  let why = '', todo = '';
  if (!v.ok && total) {
    if (oldEngine) {
      why = '이 답을 만든 뒤 앱의 자료(사본)가 새로 갱신됐기 때문일 가능성이 커요. 지금 켜진 엔진은 옛 판이라 <b>그때 자료가 아니라 오늘 자료로</b> 다시 계산했어요. 자료가 바뀌면 숫자가 같아도 결과 요약값이 달라져요.';
      todo = '엔진을 새 판으로 다시 켠 뒤 한 번 더 「검증하기」를 눌러 주세요. 새 판은 <b>그때 쓴 자료로 고정해서</b> 다시 계산하므로, 답이 맞다면 「똑같이 나왔어요」가 나와야 정상이에요.';
    } else if (v.snapshot_note) {
      why = '그때 쓴 자료(사본)가 남아 있지 않아 오늘 자료로 다시 계산했어요. 그 사이 자료가 갱신됐다면 달라질 수 있어요.';
      todo = '자료 사본 폴더를 지우지 않고 보관하면 이런 경우를 막을 수 있어요.';
    } else {
      why = '그때와 <b>같은 자료로 고정해서</b> 다시 계산했는데도 결과가 달랐어요. 계산 규칙(앱 버전)이 바뀌었거나, 확인서가 다른 앱에서 만들어졌을 수 있어요.';
      todo = '다른 결과가 나온 단계를 개발 담당에게 알려 주세요. (아래 「기술 정보」의 값을 함께 전달)';
    }
  }
  const head = v.ok ? ['ok', '✓', '앱이 다시 계산해도 똑같이 나왔어요', `${total}단계 모두 같아요. 같은 근거로 누가 다시 계산해도 같은 결과가 나오는 답이에요.`]
    : total ? ['ng', '!', '다시 계산했더니 다르게 나왔어요', `${total}단계 중 ${matched ? `${matched}단계만 같았어요` : '같은 단계가 없었어요'}. 답이 틀렸다는 뜻은 아니에요 — 아래 이유를 보세요.`]
      : ['ng', '!', '검증하지 못했어요', esc(v.reason || '')];
  $vr.innerHTML = `<div class="vf-res ${head[0]}" data-keep-lines>
      <div class="vf-big"><span class="vf-ic" aria-hidden="true">${head[1]}</span>
        <div><b>${head[2]}</b><span>${head[3]}${label ? `<br><small>검증한 답: ${esc(label)}</small>` : ''}</span></div></div>
      ${total ? `<ul class="vf-rows">${rows.map((r) => `<li class="${r.match ? 'y' : 'n'}"><span>${r.match ? '✓' : '✗'}</span>${esc(r.name)}<em>${r.match ? '같음' : '다르게 나옴'}</em></li>`).join('')}</ul>` : ''}
      ${why ? `<div class="vf-why"><b>왜 다르게 나왔나요?</b><p>${why}</p></div>` : ''}
      ${todo ? `<div class="vf-todo"><b>어떻게 하면 되나요?</b><p>${todo}</p></div>` : ''}
      ${v.snapshot_used ? `<p class="muted" style="font-size:13px;margin-top:8px">그때 쓴 자료 사본(${esc(v.snapshot_used)})으로 고정해 다시 계산했어요.</p>` : ''}
    </div>
    ${total ? `<details class="rs-fold"><summary>기술 정보 (단계별 결과 요약값)</summary><div class="rs-tbl"><table><thead><tr><th>단계</th><th>그때</th><th>지금</th><th>같은가</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.name)}</td><td class="rs-hash" title="${esc(r.then)}">${esc(short(r.then))}</td><td class="rs-hash" title="${esc(r.now)}">${esc(short(r.now))}</td><td>${r.match ? '<span class="vf-y">같음</span>' : '<span class="vf-n">다름</span>'}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted" style="font-size:12px" data-keep-lines>결과 요약값(지문·해시)은 그 단계 계산 결과를 짧은 글자로 줄인 값이에요. 숫자가 하나만 달라져도 완전히 다른 값이 돼요. 마우스를 올리면 전체 값이 보여요.</p></details>` : ''}`;
  return v;
}
function extractReceipt(text) {
  try { const j = JSON.parse(text); if (j && j.format) return j; } catch (e) { /* html일 수 있음 */ }
  const doc = new DOMParser().parseFromString(text, 'text/html');
  for (const s of doc.querySelectorAll('script[type="application/json"], script[type="application/ld+json"], pre, code')) {
    try { const j = JSON.parse(s.textContent); if (j && String(j.format || '').startsWith('modu-research-receipt')) return j; if (j && j.receipt) return j.receipt; } catch (e) { /* 다음 후보 */ }
  }
  const i = text.indexOf('{"format"');
  for (let k = text.lastIndexOf('}'); i >= 0 && k > i; k = text.lastIndexOf('}', k - 1)) { try { return JSON.parse(text.slice(i, k + 1)); } catch (e) { /* 더 짧게 */ } }
  return null;
}

/* ---------- 11. 최근 본 답 (D4) · 배우는 길 (D8) · 작동 원리 (D10 일부) ---------- */
function remember(a, id) {
  const list = Store.get(KEY('recent'), []).filter((x) => x.id !== id);
  list.unshift({ id, name: a.name, title: cardName(a.card, a.card_title), head: vfHeadOf(a), keys: vfKeysOf(a), cutoff: a.cutoff, at: new Date().toISOString() });   // v0.39.39 답 내용 한 줄(head)도 남김
  Store.set(KEY('recent'), list.slice(0, 30));
}
function viewRecent() {
  crumbs(-1); tab('#/recent');
  const list = Store.get(KEY('recent'), []);
  view().innerHTML = `<section class="rs-head"><h2>최근 본 답</h2><p>이 브라우저에서 연 답(최대 30개) · 다른 기기에는 없음</p></section>
    ${list.length ? `<ul class="rs-lines">${list.map((x) => `<li class="rs-line" style="grid-template-columns:1fr auto;align-items:center"><div><div class="lbl">${esc(x.name)} · ${esc(x.title)}</div><div class="muted" style="font-size:13px">기준 <span class="rs-date">${esc(x.cutoff ? fmtCut(x.cutoff) : '지금')}</span> · 연 시각 ${esc(new Date(new Date(x.at).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' '))}</div></div><a class="btn" href="#/answer/${esc(x.id)}">다시 열기</a></li>`).join('')}</ul>
    <p><button class="btn" type="button" id="rc-clear">목록 지우기</button></p>` : '<div class="rs-empty">본 답 없음</div>'}`;
  const c = $('#rc-clear'); if (c) c.onclick = () => { Store.set(KEY('recent'), []); viewRecent(); };
}
/* 배우는 길 안내 — 엔진 문장은 엔진 기존 화면의 단추 이름(「그때는 어땠나?」 등)을 가리켜 이 화면과 맞지 않음.
   그래서 과제 id별로 이 화면 기준 안내를 두고, 엔진 원문은 마우스를 올리면 보이게 title 속성으로 남김 */
/* 배우는 길 (v0.39.26 쉽게, PM 2026-11-16): 진도 크게 · 「다음에 해 볼 것」 한 개를 크게 · 단계별 체크리스트 + 「해 보기 ›」 바로 가기.
   진도(완료 여부)는 엔진 /api/learn 그대로. 글자만 쉬운 말로 바꿈 */
const LEARN_STAGE = { read: ['답 읽기', '숫자가 어디서 왔는지 확인해요'], think: ['따져 보기', '그때 알던 것과 내 생각을 나눠요'], prove: ['증명하기', '남도 똑같이 확인할 수 있게 해요'] };
const LEARN = {   // [제목, 이렇게 해 보세요, 왜 해 보나요, 바로 가기]
  ask: ['첫 질문 해 보기', '회사를 하나 고르고 질문 카드를 눌러 보세요.', '리서치는 정답이 아니라 질문에서 시작해요.', '#/'],
  evidence: ['숫자의 출처 열어 보기', '답에 있는 숫자 옆 「근거 ›」를 눌러 보세요.', '이 숫자가 어디서 왔는지 직접 확인하는 습관이에요.', '#/recent'],
  strip: ['답이 만들어진 과정 보기', '답 아래 「만든 과정」을 펼치거나 「작동 원리」 탭을 열어 보세요.', '어떻게 만들었는지 알아야 얼마나 믿을지 정할 수 있어요.', '#/how'],
  then: ['그때와 지금 비교하기', '답 아래 「그때는 어땠나?」에서 날짜를 바꿔 보세요.', '나중에 안 사실로 과거를 평가하지 않는 연습이에요.', '#/recent'],
  crowd: ['내 예상 숫자 적기', '「증권사들은 실적을 어떻게 보나?」 답에서 올해 실적 예상을 적어 보세요.', '사실과 내 생각을 나눠 적는 연습이에요.', '#/'],
  note: ['예상한 이유 적기', '「가설 일지」에서 내 예상 옆에 이유를 한 줄 적어 보세요.', '나중에 채점될 때 무엇을 맞히고 놓쳤는지 돌아볼 수 있어요.', '#/journal'],
  verify: ['다시 계산해서 확인하기', '「근거 검증」에서 최근 본 답의 「검증하기」를 눌러 보세요.', '같은 근거면 누가 계산해도 같은 결과가 나와야 해요.', '#/verify'],
  share: ['남에게 보낼 페이지 만들기', '답 아래 「공유용 페이지」를 내려받아 보세요.', '결론 대신 근거를 보내면, 받는 사람이 직접 확인할 수 있어요.', '#/recent'],
  expert: ['전문가 모드 둘러보기', '전문가 모드에서 「예시 사례」를 하나 실행해 보세요.', '답이 지나온 단계를 그림으로 보고, 값을 바꿔 다시 계산해 봐요.', 'EXPERT'],
};
/* v0.39.30 (PM 선택 「규율 3가지 중심」): 좋은 리서치의 습관 3가지를 예시 그림으로 가르치고, 과제는 「직접 해 본 증거」로 작게.
   과제 → 습관 배치: 출처(evidence·strip·verify) · 그때 기준(then) · 사실과 생각(crowd·note) · 기본 사용(ask·share·expert). 완료 판정은 엔진 그대로 */
const HABITS = [
  { key: 'src', title: '숫자를 보면 「어디서 나왔지?」부터', rule: '출처를 확인해요', tasks: ['evidence', 'strip', 'verify'],
    why: '출처를 댈 수 없는 숫자는 소문과 같아요. 이 앱의 숫자는 모두 「근거 ›」를 누르면 원문과 계산 방법이 나와요.',
    ex: () => `<div class="hb-flow"><span class="hb-num">○○회사 영업이익 <b>○○조 원</b></span><i>→</i><span class="hb-btn">근거 ›</span><i>→</i><span class="hb-src">DART 사업보고서<br><small>연결 손익계산서 · 접수일 · 원문 지문</small></span></div>` },
  { key: 'then', title: '그때 알 수 있던 것만으로 판단해요', rule: '「뒤늦은 지혜」를 빼요', tasks: ['then'],
    why: '결과를 안 뒤에 「그때 이랬어야지」 하는 건 판단 연습이 아니에요. 기준 날짜를 고르면 그 뒤에 나온 자료는 자동으로 가려져요.',
    ex: () => `<div class="hb-time"><div class="hb-line"><span class="seen" style="width:62%"></span><span class="hide" style="width:38%"></span><em style="left:62%">기준 날짜</em></div><div class="hb-tl"><span>이 앞의 자료만 사용</span><span>이 뒤 자료는 가림</span></div></div>` },
  { key: 'tier', title: '사실과 내 생각을 섞지 않아요', rule: '사실 · 계산 · 예상을 나눠요', tasks: ['crowd', 'note'],
    why: '공시된 사실, 앱이 계산한 값, 증권사나 내가 예상한 값은 무게가 달라요. 답의 숫자마다 이 셋 중 무엇인지 표시가 붙어요.',
    ex: () => `<div class="hb-tiers">${tier('fact', '자료로 확인')}<small>공시된 실제 숫자</small>${tier('calc', '계산한 값')}<small>앱이 정해진 식으로 계산</small>${tier('estimate', '추정·가정')}<small>증권사·내 예상</small></div>` },
];
const BASIC = ['ask', 'share', 'expert'];
async function viewLearn() {
  crumbs(-1); tab('#/learn');
  view().innerHTML = '<div class="rs-empty">불러오는 중…</div>';
  let l; try { l = await api('/api/learn'); } catch (e) { view().innerHTML = errBox(e); return; }
  const all = Object.fromEntries((l.stages || []).flatMap((s) => s.tasks || []).map((t) => [t.id, t]));
  const info = (id) => { const t = all[id] || { id }; const m = LEARN[id] || [t.short || t.title || id, t.how || '', t.why || '', '']; const go = m[3] === 'EXPERT' ? (typeof URLS !== 'undefined' && URLS.expert_mode) || '' : m[3]; return { id, done: !!t.done, title: m[0], how: m[1], go }; };
  const item = (id) => { const i = info(id); return `<li class="${i.done ? 'done' : ''}"><span class="hb-c" aria-hidden="true">${i.done ? '✓' : ''}</span><div><b>${esc(i.title)}</b><small>${esc(i.how)}</small></div>${i.done ? '<em>해 봤어요</em>' : (i.go ? `<a href="${esc(i.go)}">해 보기 ›</a>` : '')}</li>`; };
  const got = HABITS.filter((h) => h.tasks.every((id) => info(id).done)).length;
  const done = l.done ?? 0, total = l.total ?? 9;
  view().innerHTML = `<section class="rs-head"><h2>배우는 길 · 좋은 리서치의 습관 3가지</h2><p>이 앱의 모든 화면은 아래 <b>3가지 습관</b>을 지키도록 만들어졌어요. 예시를 보고, 오른쪽 과제를 <b>직접 해 보면</b> 습관이 몸에 붙어요.</p></section>
    <div class="hb-sum" data-keep-lines><b>${got} / 3</b><span>익힌 습관</span><i></i><span class="muted">직접 해 본 과제 ${esc(done)} / ${esc(total)}</span></div>
    ${HABITS.map((h, k) => { const ok = h.tasks.every((id) => info(id).done); return `<section class="hb-card ${ok ? 'ok' : ''}" data-keep-lines>
      <div class="hb-h"><span class="hb-n">${k + 1}</span><div><span class="hb-rule">${esc(h.rule)}</span><h3>${esc(h.title)}</h3></div>${ok ? '<span class="hb-badge">익혔어요 ✓</span>' : ''}</div>
      <div class="hb-body"><div class="hb-ex"><span class="hb-lab">예시</span>${h.ex()}<p>${esc(h.why)}</p></div>
        <div class="hb-do"><span class="hb-lab">직접 해 보기</span><ul>${h.tasks.map(item).join('')}</ul></div></div></section>`; }).join('')}
    <details class="rs-fold hb-basic"><summary>기본 사용법 ${BASIC.filter((id) => info(id).done).length}/${BASIC.length} — 질문하기 · 공유 페이지 · 전문가 모드</summary><ul class="hb-list">${BASIC.map(item).join('')}</ul></details>`;
}
/* 그때 vs 지금 나란히 (D3): 같은 질문, 기준 날짜만 다른 두 답. 글자는 그대로, 같은 이름(label)끼리 한 줄에 */
async function viewCompare(x, y) {
  crumbs(3); tab('');
  view().innerHTML = '<div class="rs-empty">두 답을 불러오는 중…</div>';
  let p; let q;
  try { [p, q] = await Promise.all([api(`/api/easy/answer/${encodeURIComponent(x)}`), api(`/api/easy/answer/${encodeURIComponent(y)}`)]); } catch (e) { view().innerHTML = errBox(e); return; }
  const side = (a, id, who) => `<div class="card" style="display:flex;flex-direction:column;gap:8px">
      <div class="rs-meta"><span class="chip">${who}</span><span>기준 날짜 <b class="rs-date">${esc(fmtCut(a.cutoff))}</b></span></div>
      <p class="rs-headline-sub">${esc(a.headline)}</p>
      <div class="rs-counts">${tier('fact', `자료로 확인 ${a.count?.fact ?? 0}건`)}${tier('calc', `계산한 값 ${a.count?.calc ?? 0}건`)}${tier('estimate', `추정·가정 ${a.count?.estimate ?? 0}건`)}</div>
      <p class="muted" style="font-size:13px">아직 모르는 것 ${(a.unknown || []).length}건 · AI 모델 호출 ${esc(a.process?.model_calls ?? 0)}회</p>
      <a class="btn" href="#/answer/${esc(id)}">이 답 전체 보기</a></div>`;
  const labels = [...new Set([...(p.key || []), ...(q.key || [])].map((it) => it.label))];
  const pick = (a, l) => (a.items || a.key || []).find((it) => it.label === l) || (a.key || []).find((it) => it.label === l);
  const one = (it) => (it ? `${tier(it.tier, it.tier_label)}${pretty(it.text)}` : '<span class="muted">이 날짜 답에는 없음</span>');
  const notThis = [p.not_this, ...(p.notices || []), ...(p.limits || [])].filter(Boolean);
  view().innerHTML = `<section class="rs-head"><h2>그때 vs 지금</h2><p>${esc(p.name)} · ${esc(cardName(p.card, p.card_title))}<br>같은 질문, 기준 날짜만 다른 두 답</p></section>
    <div class="rs-cmp">${side(p, x, '먼저 본 답')}${side(q, y, '다시 물은 답')}</div>
    <section style="display:flex;flex-direction:column;gap:10px"><h3 style="font-size:17px">핵심 숫자 나란히</h3>
      ${labels.map((l) => `<div class="rs-cmp-row"><div class="lbl">${esc(l)}</div><div class="rs-cmp"><div>${one(pick(p, l))}</div><div>${one(pick(q, l))}</div></div></div>`).join('')}</section>
    <section class="rs-box not"><h3><i class="ti ti-info-circle" aria-hidden="true"></i>이 결과가 아닌 것</h3><ul>${notThis.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></section>`;
}

/* 가설 일지 (D7): 내 가정 · 그때 증권사 · 그때 모두 · 실제. 채점 규칙은 엔진 문장(rule) 그대로 */
const JST = { pending: '실제 공시 기다림', scored: '채점됨' };
/* 가설 일지 (v0.39.24 쉽게, PM 2026-11-16): 한 줄 설명 · 3단계 · 숫자 타일 · 주제마다 「한 줄 눈금 그림」(나 · 그때 증권사 · 그때 모두 · 실제)
   · 한 문장 풀이. 엔진 /api/journal 값을 그대로 그림(새 계산은 차이·비율 표시뿐). 사고팔기 판단 없음 */
const jnMoney = (mn) => { const v = Number(mn); if (mn == null || mn === '' || !Number.isFinite(v)) return '—'; const a = Math.abs(v);
  return a >= 1e6 ? `${(v / 1e6).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}조 원` : `${Math.round(v / 100).toLocaleString('ko-KR')}억 원`; };
function jnLine(e, actual) {   // 한 줄 그림: 위 = 나·실제, 아래 = 증권사·모두 (글자가 겹치지 않게 칸을 나눔)
  const bt = e.broker_then, cr = e.crowd_then && e.crowd_then.shown ? e.crowd_then : null;
  const act = actual ? Number(actual.value_mn) : null;
  const vals = [Number(e.value_mn)];
  if (bt) vals.push(Number(bt.min), Number(bt.max), Number(bt.median));
  if (cr) vals.push(Number(cr.q1), Number(cr.q3), Number(cr.median));
  if (act != null) vals.push(act);
  const ok = vals.filter(Number.isFinite);
  let lo = Math.min(...ok), hi = Math.max(...ok);
  const pad = (hi - lo) * 0.15 || Math.abs(hi) * 0.1 || 1; lo -= pad; hi += pad;
  const X = (v) => (((Number(v) - lo) / (hi - lo)) * 100).toFixed(2);
  const mark = (v, cls, lane, text) => `<i class="jl-dot ${cls}" style="left:${X(v)}%"></i><span class="jl-lab ${cls} ${lane}" style="left:${X(v)}%">${text}</span>`;
  const near = (a, b) => a != null && b != null && Math.abs(Number(X(a)) - Number(X(b))) < 18;   // 글자가 겹칠 만큼 가까우면 한 칸 더 바깥으로
  return `<div class="jl" role="img" aria-label="내 예상과 증권사${cr ? '·다른 사용자' : ''}${act != null ? '·실제' : ''} 위치 비교">
    <div class="jl-track">
      ${bt ? `<i class="jl-band br" style="left:${X(bt.min)}%;width:${Math.max(Number(X(bt.max)) - Number(X(bt.min)), 0.8)}%" title="증권사 전망 범위 ${esc(jnMoney(bt.min))} ~ ${esc(jnMoney(bt.max))}"></i>` : ''}
      ${act != null ? `<i class="jl-act" style="left:${X(act)}%"></i>` : ''}
      ${bt ? mark(bt.median, 'br', 'dn1', `증권사 중간값<b>${esc(jnMoney(bt.median))}</b>`) : ''}
      ${cr ? mark(cr.median, 'cr', bt && near(cr.median, bt.median) ? 'dn2' : 'dn1', `다른 사용자<b>${esc(jnMoney(cr.median))}</b>`) : ''}
      ${mark(e.value_mn, 'me', 'up1', `내 예상<b>${esc(jnMoney(e.value_mn))}</b>`)}
      ${act != null ? mark(act, 'act', near(act, e.value_mn) ? 'up2' : 'up1', `실제<b>${esc(jnMoney(act))}</b>`) : ''}
    </div>
    ${bt ? `<p class="jl-cap">연한 막대 = 증권사 ${esc(bt.n)}곳의 예상 범위(가장 낮은 ${esc(jnMoney(bt.min))} ~ 가장 높은 ${esc(jnMoney(bt.max))})</p>` : ''}
  </div>`;
}
function jnSteps(e, g, gi, rows) {
  const bt = e.broker_then, mine = Number(e.value_mn);
  const what = `${g.fiscal_year}년 ${g.metric_label}`;
  const stage = e.status === 'scored' ? 3 : e.status === 'after' ? 0 : 2;
  const cls = (k) => (stage === 0 ? 'skip' : stage === 3 || k < stage ? 'done' : k === stage ? 'now' : 'next');
  const mark = (k) => (cls(k) === 'done' ? '✓' : k);
  const notes = rows.filter((r) => r.note);
  const periods = [...new Set(rows.map((r) => r.period).filter(Boolean))];
  let cmp = '';
  if (bt && Number(bt.median)) {
    const d = mine - Number(bt.median), pc = (d / Math.abs(Number(bt.median))) * 100;
    cmp = Math.abs(pc) < 0.5 ? '나는 증권사들과 <b>거의 같게</b> 봤어요.'
      : `나는 증권사들보다 <b>${esc(jnMoney(Math.abs(d)))} ${d > 0 ? '높게' : '낮게'}</b> 봤어요 (${pc > 0 ? '+' : ''}${pc.toFixed(1)}%).`;
  }
  const s1 = `<b>${esc(e.period.replace('-', '년 '))}월</b>에 ${esc(g.metric_label)}을 <b class="jn-big">${esc(jnMoney(mine))}</b>으로 예상했어요.
    ${notes.length ? `<div class="jn-why"><span>내가 적은 이유</span>${notes.map((r) => `<p>${esc(r.note)}</p>`).join('')}</div>` : ''}`;
  const memo = g.ticker && g.fiscal_year && g.metric && periods.length ? `<form class="jn-memo" data-note="${gi}">
      ${periods.length > 1 ? `<select class="rs-input" name="period" aria-label="적은 달">${periods.map((p) => `<option>${esc(p)}</option>`).join('')}</select>` : `<input type="hidden" name="period" value="${esc(periods[0])}">`}
      <textarea class="rs-input" name="note" maxlength="300" rows="2" required aria-label="예상한 이유" placeholder="${notes.length ? '이유를 더 적거나 고쳐 적기' : '왜 이렇게 예상했나요? 이유를 적어 두면 나중에 돌아보기 좋아요'} (300자까지)"></textarea>
      <button class="btn btn-v">이유 저장</button></form>` : '';
  const s2 = bt ? `그때 증권사 ${esc(bt.n)}곳은 보통 <b>${esc(jnMoney(bt.median))}</b>으로 봤어요. ${cmp}${bt.thin ? ' <span class="muted">(증권사가 3곳 미만이라 참고만)</span>' : ''}`
    : '그때는 비교할 증권사 예상이 없었어요.';
  let s3;
  if (stage === 3) {
    const m = Math.abs(Number(e.mine_err_pct)), b = e.broker_err_pct != null ? Math.abs(Number(e.broker_err_pct)) : null;
    const mx = Math.max(m, b ?? 0) || 1;
    const who = { me: '<b>내 예상</b>이 실제에 더 가까웠어요!', broker: '이번엔 <b>증권사</b>가 실제에 더 가까웠어요.', tie: '나와 증권사가 <b>거의 똑같이</b> 가까웠어요.' }[e.closer] || '';
    s3 = `실제 ${esc(what)}은 <b class="jn-big">${esc(jnMoney(g.actual.value_mn))}</b>이었어요. ${who}
      <div class="jn-err"><div><span>내 예상과 실제 차이</span><i style="width:${(m / mx * 100).toFixed(1)}%" class="me"></i><b>${m.toFixed(1)}%</b></div>
      ${b != null ? `<div><span>증권사와 실제 차이</span><i style="width:${(b / mx * 100).toFixed(1)}%" class="br"></i><b>${b.toFixed(1)}%</b></div>` : ''}</div>
      <p class="muted" style="font-size:13px">막대가 짧을수록 실제에 가까웠다는 뜻이에요.</p>`;
  } else if (stage === 0) {
    s3 = '실제가 이미 발표된 뒤에 적은 예상이라 채점하지 않아요. (답을 보고 적으면 공정하지 않으니까요)';
  } else {
    s3 = `${esc(what)} 실제 숫자가 공시되면 <b>나 vs 증권사</b> 중 누가 더 가까웠는지 자동으로 알려 드려요. 따로 하실 일은 없어요.`;
  }
  const step = (k, title, body, extra = '') => `<li class="jn-step ${cls(k)}"><span class="jn-n" aria-hidden="true">${mark(k)}</span>
    <div class="jn-sb"><h3>${k}. ${title}${cls(k) === 'now' ? ' <em>지금 여기</em>' : ''}</h3><div class="jn-txt">${body}</div>${extra}</div></li>`;
  return `<ol class="jn-steps" data-keep-lines>
    ${step(1, '내 예상 적기', s1)}
    ${step(2, '실제 발표 기다리기', s2, jnLine(e, stage === 3 ? g.actual : null) + (stage !== 3 ? memo : ''))}
    ${step(3, '자동 채점', s3, stage === 3 ? memo : '')}
  </ol>`;
}
async function viewJournal() {
  crumbs(-1); tab('#/journal');
  view().innerHTML = '<div class="rs-empty">불러오는 중…</div>';
  let j; try { j = await api('/api/journal'); } catch (e) { view().innerHTML = errBox(e); return; }
  const s = j.summary || {};
  const groups = j.groups || [];
  const tile = (n, lab, cls = '') => `<div class="jn-tile ${cls}"><b>${n}</b><span>${lab}</span></div>`;
  view().innerHTML = `<section class="rs-head"><h2>가설 일지</h2><p>실적을 <b>미리 예상해 적어 두면</b>, 실제 숫자가 나왔을 때 <b>나와 증권사 중 누가 더 맞혔는지</b> 알려 드려요.</p></section>
    <div class="jn-tiles">
      ${tile(esc(s.entries ?? 0) + '개', '적어 둔 예상')}
      ${tile(esc(s.pending ?? 0) + '개', '발표 기다리는 중')}
      ${tile(esc(s.scored ?? 0) + '개', '채점 끝')}
      ${s.scored ? tile(`${esc(s.closer_me)} : ${esc(s.closer_broker)}`, '더 가까웠던 횟수 (나 : 증권사)', 'hi') : tile(esc(s.notes ?? 0) + '개', '적어 둔 이유')}
    </div>
    ${groups.length ? groups.map((g, gi) => {
      const rows = g.entries || [];
      const last = rows[rows.length - 1];
      if (!last) return '';
      const st = { pending: ['wait', '2단계 · 발표 기다리는 중'], scored: ['done', '3단계 · 채점 끝'], after: ['skip', '채점 안 함'] }[last.status] || ['wait', JST[last.status] || last.status];
      return `<section class="card jn-card">
        <div class="jn-h"><h2>${esc(g.name)} · ${esc(g.fiscal_year)}년 ${esc(g.metric_label)}</h2><span class="jn-st ${st[0]}">${esc(st[1])}</span></div>
        ${jnSteps(last, g, gi, rows)}
        ${rows.length > 1 ? `<details class="rs-fold"><summary>예전에 적은 예상 ${rows.length}개 모두 보기</summary><div class="rs-tbl"><table><thead><tr><th>적은 달</th><th>내 예상</th><th>그때 증권사 중간값</th><th>상태</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="rs-date">${esc(r.period)}</td><td>${esc(jnMoney(r.value_mn))}${r.mine_err_pct != null ? ` <span class="muted">(실제와 ${esc(r.mine_err_pct)}%)</span>` : ''}</td><td>${r.broker_then ? esc(jnMoney(r.broker_then.median)) : '—'}</td><td>${esc(JST[r.status] || r.status)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
      </section>`;
    }).join('') : `<div class="rs-empty"><b>1. 내 예상 적기</b>부터 시작해요. 「질문하기」 → 「증권사들은 실적을 어떻게 보나?」 답 화면에서 내 예상 숫자를 적으면 여기에 나와요.</div>`}
    <details class="rs-fold"><summary>채점은 이렇게 해요</summary><div><ul class="muted" style="font-size:14px;line-height:1.8;padding-left:18px">
      <li>실제 숫자가 발표되기 <b>전에</b> 적은 예상만 채점해요.</li>
      <li>실제와 차이 = (내 예상 − 실제) ÷ 실제. 0%에 가까울수록 잘 맞힌 거예요.</li>
      <li>「증권사 중간값」은 내가 적은 날까지 나온 증권사 예상들을 줄 세웠을 때 가운데 값이에요(공식 컨센서스 아님).</li>
      <li>「다른 사용자」는 5명 이상 적었을 때만 보여요. 사고팔라는 뜻이 아니에요.</li></ul>
      <p class="muted" style="font-size:12px">엔진 규칙 원문: ${esc(j.rule)}</p></div></details>`;
  view().querySelectorAll('form[data-note]').forEach((f) => {
    f.onsubmit = async (e) => {
      e.preventDefault();
      const g = groups[+f.dataset.note];
      try { await api('/api/journal/note', { method: 'POST', body: { ticker: g.ticker, fiscal_year: g.fiscal_year, metric: g.metric, period: f.period.value, note: f.note.value.slice(0, 300) } }); toast('이유를 저장했어요'); viewJournal(); }
      catch (err) { f.insertAdjacentHTML('afterend', errBox(err)); }
    };
  });
}

/* 작동 원리 (D10): 5단계 · 10가지 특징 · 용어. 엔진 참고 화면(web/easy.js 「어떻게 일하나요?」)의 내용을
   이 화면 기준 위치와 요약형 문장으로 옮김. 최근 본 답의 단계 풀이는 엔진 글자 그대로 */
const HOW_STEPS = [['질문 이해', '질문 카드 = 정해진 근거 사슬 · 직접 질문 = 규칙으로 필요한 단계 선택', '에이전트'],
  ['자료 찾기', '공시·통계·시세 사본에서 그대로 불러오기 · 원문 문단 검색 시 원문 지문 첨부', 'RAG · 도구'],
  ['계산', '정해진 식과 규칙만 사용 · 같은 자료 → 같은 값', '계산 규칙'],
  ['검사', '값 종류 3가지 구분 · 판단 지시 표현 검사 · 기준 날짜 뒤 자료 제외', '근거 관문'],
  ['확인서', '자료 지문·단계를 담은 근거 확인서 · 누구나 재계산 · 막힌 곳은 대체 방법 제안(사람이 선택)', '확인서 · 수리 에이전트']];
/* 10가지 특징 (D10, PM 회신 11-13): [쉬운 말 한 문장 (핵심어), 이 화면에서 볼 수 있는 곳].
   문장은 엔진 web/easy.js AB_LABEL 글자 그대로. 감성분석의 「기대·우려를 판단하지 않아요」는 공모전 경계 표시라 반드시 유지 */
const HOW_ATTRS = [['가장 최근 자료로 답해요 (최신성)', '기준 날짜 선택 · 「자료 마지막 거래일」 표시'],
  ['필요한 단계를 알아서 이어요 (에이전트)', '「만든 과정」의 질문 이해 · 자유 질문 · 막힌 단계 수정'],
  ['숫자마다 근거를 열어 볼 수 있어요 (전문성)', '「근거 ›」 근거 서랍 — 원문·계산 방법·자료 지문'],
  ['읽는 법을 함께 알려 줘요 (교육형)', '「배우는 길」 · 이 화면의 용어 풀이'],
  ['내 조건·내 가정으로 볼 수 있어요 (맞춤형)', '회사·질문·기준 날짜 선택 · 내 가정 입력'],
  ['막히면 다른 길을 알려 줘요 (반응형)', '자료가 모자라 보류 시 대체 방법 제안'],
  ['누구나 다시 계산해 볼 수 있어요 (개방성)', '모두의 가정(5명 이상일 때 분포만) · 누구나 재계산하는 확인서'],
  ['지난 답을 돌아보며 고쳐 가요 (재귀성)', '전망 vs 실제 기록 · 고쳐서 다시 실행한 답 · 그때 vs 지금'],
  ['「이 가정이라면」으로 앞을 가늠해요 (예측력)', '「증권사 실적 전망」 · 「이번 분기 매출 조기 추정」 — 모두 「이 가정이라면」'],
  ['뉴스 분위기를 점수로 보여 줘요 (감성분석)', '「최근 주요 사건」의 뉴스 제목 감성 점수(사전 규칙)와 공시 뒤 주가 반응 — 기대·우려를 판단하지 않아요']];
const HOW_WORDS = [['에이전트', '질문에 맞춰 단계를 골라 잇고 실행하는 프로그램 · 이 앱은 규칙으로 동작(AI 모델 호출 없음)'],
  ['RAG', '원문에서 관련 문단을 먼저 찾아(Retrieval) 그 문단에 근거하는 방식 · 이 앱은 찾은 문단을 그대로 표시'],
  ['근거 관문', '답이 나가기 전 값 종류·금지 표현·기준 날짜 검사 단계'], ['지문(해시)', '자료가 한 글자만 바뀌어도 달라지는 고유 번호'],
  ['근거 확인서', '「이 근거 → 이 결과」를 담은 파일 · 결과의 정답·투자 보증 아님']];
/* 작동 원리 (v0.39.31 쉽게, PM 2026-11-16): 한 문장 핵심 → 예시 질문 하나가 5단계를 지나가는 그림(쉬운 말, 전문 용어는 작게)
   → 「AI가 지어내지 않아요」 → 10가지 특징은 2줄 카드 격자(문장은 HOW_ATTRS 그대로) → 용어 풀이 접힘 */
const HOW_EASY = [   // [아이콘, 쉬운 이름, 무엇을 하나, 예시(삼성전자 영업이익은?), 전문 용어]
  ['ti-help-circle', '질문 알아듣기', '질문 속 낱말로 무엇을 계산할지 정해요', '「실적」 질문이구나 → 실적 단계를 골라요', '에이전트'],
  ['ti-file-search', '자료 가져오기', '공시·통계·시세 원본에서 그대로 가져와요', 'DART 사업보고서의 영업이익 숫자를 그대로', 'RAG · 도구'],
  ['ti-calculator', '계산하기', '정해진 식으로만 계산해요', '전년 대비 증가율 = (올해 ÷ 작년) − 1', '계산 규칙'],
  ['ti-shield-check', '검사하기', '틀리거나 위험한 말이 없는지 걸러요', '사고팔라고 권하는 말, 기준 날짜 뒤 자료가 섞였는지 확인', '근거 관문'],
  ['ti-file-check', '영수증 붙이기', '어떤 자료로 어떻게 계산했는지 기록해요', '누구나 이 기록으로 다시 계산해 볼 수 있어요', '근거 확인서'],
];
function viewHow() {
  crumbs(-1); tab('#/how');
  api('/api/learn/mark', { method: 'POST', body: { task: 'strip' } }).catch(() => {});
  const last = A && A.process ? A.process : null;
  view().innerHTML = `<section class="rs-head"><h2>작동 원리 · 이 앱은 답을 이렇게 만들어요</h2><p><b>AI가 지어내지 않아요.</b> 정해진 순서대로 원본 자료를 가져와 계산하고, 그 과정을 영수증처럼 남겨요.</p></section>
    <section class="hw-ex" data-keep-lines><span class="hw-q"><i class="ti ti-message-chatbot" aria-hidden="true"></i> 예를 들어 「<b>삼성전자 영업이익은?</b>」이라고 물으면</span>
      <ol class="hw-flow">${HOW_EASY.map(([ic, t, d, ex, k], i) => `<li><span class="hw-n">${i + 1}</span><i class="ti ${ic} hw-ic" aria-hidden="true"></i><b>${esc(t)}</b><p>${esc(d)}</p><div class="hw-eg">${esc(ex)}</div><small>전문 용어: ${esc(k)}</small></li>`).join('')}</ol>
      <p class="hw-out"><i class="ti ti-chevron-right" aria-hidden="true"></i> 그래서 <b>숫자마다 「근거 ›」</b>를 누르면 원본과 계산 방법이 나오고, <b>같은 질문 · 같은 기준 날짜면 언제나 같은 답</b>이 나와요.</p></section>
    <div class="hw-ai" data-keep-lines><b>${esc(last?.model_calls ?? 0)}회</b><div><strong>AI 모델 호출 횟수</strong><span>질문 알아듣기 · 자료 가져오기 · 계산은 모두 AI 없이 정해진 규칙으로 해요. 그래서 그럴듯하게 지어낸 숫자가 들어갈 틈이 없어요.</span></div></div>
    <section class="card" style="display:flex;flex-direction:column;gap:12px"><div class="card-h"><h2>이 앱의 10가지 특징</h2><span class="muted" style="font-size:13px">각 특징을 직접 볼 수 있는 곳</span></div>
      <div class="hw-feats">${HOW_ATTRS.map(([a, d]) => { const m = String(a).match(/^(.*?)\s*\(([^)]+)\)\s*$/); return `<div class="hw-feat"><span class="hw-tag">${esc(m ? m[2] : '')}</span><b>${esc(m ? m[1] : a)}</b><small>볼 수 있는 곳 · ${esc(d)}</small></div>`; }).join('')}</div></section>
    <details class="rs-fold"><summary>용어 풀이 (에이전트 · RAG · 지문 등)</summary><div><dl class="rs-kv">${HOW_WORDS.map(([a, d]) => `<dt>${esc(a)}</dt><dd>${esc(d)}</dd>`).join('')}</dl></div></details>
    ${last ? `<details class="rs-fold"><summary>최근 본 답은 실제로 어떻게 만들어졌나 (엔진 설명)</summary><div><ul class="rs-lines">${(last.steps || []).map((x) => `<li class="rs-line" style="grid-template-columns:1fr"><div><div class="lbl">${esc(x.title)} · ${esc(x.tech_name)}</div><div>${esc(x.tech)}</div><div class="rs-chips">${(x.attrs || []).map((y) => `<span>${esc(y)}</span>`).join('')}</div></div></li>`).join('')}</ul></div></details>` : ''}`;
}

/* ---------- 12. 길 찾기: 주소 # 뒤 ---------- */
/* ---------- 관심회사 공시함 (엔진 v0.38~v0.39 쉬운 화면 watch.js 를 옮김 · PM 2026-11-15) ----------
   관심 회사 담기 → 주요 공시를 숫자로(1·2등급) · 새로 나온 공시 자동 확인(등급별) · 주가가 크게 움직인 날 같은 날 공시(KIS 감지).
   엔진 API(/api/watch*, /api/easy/run card=filing)를 그대로 부르고 엔진이 준 글자는 바꾸지 않는다. 좋다·나쁘다 판단 없음. */
const W = { pick: null, list: [], limit: 0, open: null, ac: null, opt: { sort: 'name', group: 'all', sector: '', q: '' } };
const wWon = (v) => (v == null ? '—' : v >= 1e12 ? `${(v / 1e12).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}조` : `${Math.round(v / 1e8).toLocaleString('ko-KR')}억`);
const wKst = (iso) => { if (!iso) return '—'; const d = new Date(iso); if (isNaN(d)) return String(iso); const k = new Date(d.getTime() + 9 * 3600 * 1000).toISOString(); return `${+k.slice(5, 7)}/${+k.slice(8, 10)} ${k.slice(11, 16)}`; };   // 한국 시각 「11/15 21:25」
const wHint = (s) => `<p class="muted" style="font-size:13px">${s}</p>`;
/* v0.39.36 「?」 풍선: 꼭 읽지 않아도 되는 설명은 ?에 마우스를 대거나(또는 눌러) 볼 때만 — 글자는 엔진이 준 그대로 */
document.addEventListener('click', (e) => { if (e.target.closest('summary .qtip')) e.preventDefault(); });   // 접는 칸 제목 속 ?를 눌러도 칸이 접히지 않게
const qTip = (html, label = '설명 보기') => `<span class="qtip" tabindex="0" role="button" aria-label="${esc(label)}"><b aria-hidden="true">?</b><span class="qtip-b" role="tooltip">${html}</span></span>`;
const wTag = (t) => `<span class="chip">${esc(t)}</span>`;

async function viewWatch() {
  crumbs(-1); tab('#/watch');
  view().innerHTML = `<section class="rs-head"><h2>관심회사 공시함</h2><p>관심 회사의 주요 공시를 숫자로 · 새 공시 자동 확인 · 주가가 크게 움직인 날의 같은 날 공시</p></section>
    <div class="rs-box not"><p>공시 종류·등급은 제목으로 나눈 것이고 좋다·나쁘다를 뜻하지 않아요. 사거나 팔라는 판단은 하지 않아요.</p></div>
    <section class="card" style="display:flex;flex-direction:column;gap:10px"><div class="card-h"><h2>새로 나온 공시</h2></div><div id="wNew"><div class="rs-empty">불러오는 중…</div></div></section>
    <section class="card" style="display:flex;flex-direction:column;gap:10px"><div class="card-h"><h2>내 관심회사</h2></div><div id="wList"><div class="rs-empty">불러오는 중…</div></div></section>
    <section class="card" style="display:flex;flex-direction:column;gap:10px"><div class="card-h"><h2>회사 담기</h2></div><div id="wPick"><div class="rs-empty">불러오는 중…</div></div></section>`;
  const r = await Promise.allSettled([wLoadList(), wLoadPick(), wLoadNew()]);
  r.forEach((x, i) => { if (x.status === 'rejected') { const box = ['#wList', '#wPick', '#wNew'][i]; if ($(box)) $(box).innerHTML = errBox(x.reason); } });
}
async function wLoadList() { const r = await api('/api/watch'); W.list = r.rows; W.limit = r.limit; wDrawList(); }
async function wLoadPick() {
  W.pick = await api(`/api/watch/pick?${qs({ sort: W.opt.sort, group: W.opt.group, sector: W.opt.sector, q: W.opt.q, cutoff: cutoff() })}`);
  wDrawPick();
}
function wDrawPick() {
  const p = W.pick; const have = new Set(W.list.map((x) => x.ticker));
  const sel = (id, opts, cur, label) => `<select class="rs-input" style="width:auto" id="${id}" aria-label="${label}">${opts.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  $('#wPick').innerHTML = `<div class="rs-actions">
      ${sel('wSort', [['name', '가나다순'], ['code', '종목코드순'], ['cap', '시가총액순']], W.opt.sort, '정렬')}
      ${sel('wGroup', p.groups.map((g) => [g.key, g.label]), W.opt.group, '묶음')}
      ${sel('wSector', [['', '모든 업종']].concat(p.sectors.map((s) => [s, s])), W.opt.sector, '업종')}
      <input class="rs-input" style="flex:1;min-width:160px" id="wQ" placeholder="이름·종목코드 찾기" value="${esc(W.opt.q)}" aria-label="회사 찾기"></div>
    ${wHint(`${esc(p.universe_note)} ${esc(p.cap_note)}${W.opt.group === 'smallmid' ? ` ${esc(p.smallmid_note)}` : ''}`)}
    <div class="rs-tbl" style="max-height:360px;overflow:auto"><table><thead><tr><th>회사</th><th>종목코드</th><th>업종</th><th>시가총액</th><th>순위</th><th></th></tr></thead><tbody>
    ${p.rows.map((r) => `<tr><td>${esc(r.name)}${r.kospi200 ? ` ${wTag('코스피200')}` : ''}</td><td class="rs-date">${esc(r.ticker)}</td><td>${esc(r.krx_sector || (r.market === 'US' ? '해외' : ''))}</td>
      <td class="n">${r.cap ? esc(wWon(r.cap)) : '—'}</td><td class="n">${r.cap_rank || '—'}</td>
      <td>${have.has(r.ticker) ? '<span class="muted">담음</span>' : `<button class="btn" type="button" data-add="${esc(r.ticker)}">담기</button>`}</td></tr>`).join('')}</tbody></table></div>
    ${wHint(`${esc(p.count)}곳`)}`;
  const re = () => wLoadPick().catch((e) => toast(e.message));
  $('#wSort').onchange = (e) => { W.opt.sort = e.target.value; re(); };
  $('#wGroup').onchange = (e) => { W.opt.group = e.target.value; re(); };
  $('#wSector').onchange = (e) => { W.opt.sector = e.target.value; re(); };
  let tq; $('#wQ').oninput = (e) => { clearTimeout(tq); tq = setTimeout(() => { W.opt.q = e.target.value; re().then(() => { const i = $('#wQ'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 300); };
  $('#wPick').querySelectorAll('[data-add]').forEach((b) => { b.onclick = async () => {
    try { const r = await api('/api/watch', { method: 'POST', body: { ticker: b.dataset.add } }); W.list = r.rows; wDrawList(); wDrawPick(); } catch (e) { toast(e.message); }
  }; });
}
function wDrawList() {
  $('#wList').innerHTML = W.list.length
    ? `${wHint(`${W.list.length} / ${esc(W.limit)}곳`)}<ul style="list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:8px">${W.list.map((r) => `<li style="border:1px solid var(--line);border-radius:10px;padding:10px 12px">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap" data-qt="${esc(r.ticker)}"><b>${esc(r.name)}</b> <span class="muted rs-date">${esc(r.ticker)}</span>
        <span style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap"><button class="btn" type="button" data-f="${esc(r.ticker)}" aria-expanded="${W.open === r.ticker}">공시 보기</button>
        <button class="btn" type="button" data-q="${esc(r.ticker)}" data-n="${esc(r.name)}">질문 카드</button>
        <button class="btn" type="button" data-x="${esc(r.ticker)}" title="관심회사에서 빼기">빼기</button></span></div>
        ${W.open === r.ticker ? '<div id="wFil" style="margin-top:10px"></div>' : ''}</li>`).join('')}</ul>`
    : wHint('아직 담은 회사가 없어요. 아래 「회사 담기」에서 「담기」를 눌러 주세요.');
  $('#wList').querySelectorAll('[data-qt]').forEach((el, i) => { if (i < 20) showQuote(el.dataset.qt, el); });   // 연구용 데이터: KIS 현재가(앞 20곳)
  $('#wList').querySelectorAll('[data-x]').forEach((b) => { b.onclick = async () => {
    try { const r = await api('/api/watch/remove', { method: 'POST', body: { ticker: b.dataset.x } }); W.list = r.rows; if (W.open === b.dataset.x) W.open = null; wDrawList(); if (W.pick) wDrawPick(); } catch (e) { toast(e.message); }
  }; });
  $('#wList').querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => { S.company = { ticker: b.dataset.q, name: b.dataset.n }; Store.set(KEY('company'), S.company); location.hash = '#/'; }; });
  $('#wList').querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { W.open = W.open === b.dataset.f ? null : b.dataset.f; wDrawList(); if (W.open) wFilings(W.open); }; });
}
async function wFilings(t) {
  const box = $('#wFil'); box.innerHTML = '<div class="rs-empty">불러오는 중…</div>';
  let r; try { r = await api(`/api/watch/filings/${encodeURIComponent(t)}`); } catch (e) { box.innerHTML = errBox(e); return; }
  box.innerHTML = `<form class="rs-actions" id="wGetF"><input class="rs-input" style="flex:1;min-width:200px" id="wNo" placeholder="DART 접수번호 14자리 (예: 20260211800925)" inputmode="numeric" maxlength="14" aria-label="DART 접수번호"><button class="btn" id="wGet">접수번호로 받기</button></form>
    ${wHint(`${esc(r.note)} 지금 숫자로 보는 공시: ${r.kinds ? r.kinds.map((k) => esc(k.label)).join(' · ') : ''}. 자회사 공시는 이 회사 숫자로 쓰지 않아요.`)}
    ${r.rows.length ? `<div class="rs-tbl" style="max-height:320px;overflow:auto"><table><thead><tr><th>접수일</th><th>종류</th><th>보고서</th><th></th></tr></thead><tbody>${r.rows.map((x) => `<tr><td class="rs-date">${esc(x.rcept_dt)}</td><td>${esc(x.kind_label)}</td>
      <td>${safeUrl(x.url) ? `<a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener">${esc(x.report_nm)}</a>` : esc(x.report_nm)}${x.added_by === 'manual' ? ' <span class="muted">(직접 받음)</span>' : ''}</td>
      <td><button class="btn btn-v" type="button" data-run="${esc(x.rcept_no)}">숫자로 보기</button></td></tr>`).join('')}</tbody></table></div>` : wHint('사본에 이 회사의 해당 공시가 아직 없어요.')}`;
  $('#wGetF').onsubmit = async (e) => {
    e.preventDefault();
    const no = $('#wNo').value.trim(); if (!/^\d{14}$/.test(no)) { toast('접수번호는 숫자 14자리예요.'); return; }
    $('#wGet').disabled = true;
    try { const g = await api('/api/watch/fetch', { method: 'POST', body: { ticker: t, rcept_no: no } });
      toast(g.new ? `받았어요: ${g.report_nm} (${g.rcept_dt})` : `이미 사본에 있어요: ${g.report_nm}`); await wFilings(t); }
    catch (err) { toast(err.message); $('#wGet').disabled = false; }
  };
  box.querySelectorAll('[data-run]').forEach((b) => { b.onclick = () => wRunFiling(t, b.dataset.run); });
}
async function wRunFiling(t, no) {
  try { const r = await api('/api/easy/run', { method: 'POST', body: { card: 'filing', company: t, cutoff: cutoff(), rcept_no: no } }); location.hash = `#/run/${r.id}`; }
  catch (e) { toast(e.message); }
}
async function wLoadNew() { W.ac = await api('/api/watch/autocheck'); wDrawNew(); }
function wDoc(x) {   // 원문 자동 받기·미리 계산 상태 (v0.38 T2-4e)
  if (x.doc_state === 'got') return `<br><span class="muted" style="font-size:12px" title="${esc(x.prep_note || '')}">${x.prep_state === 'ready' ? '원문 받음 · 미리 계산함' : '원문 받음'}</span>`;
  if (x.doc_state === 'failed') return `<br><span class="muted" style="font-size:12px" title="${esc(x.doc_note || '')}">원문 자동 받기 실패 — 누르면 다시 받아요</span>`;
  return '';
}
function wSeen(x) { return `앱이 처음 본 시각 ${wKst(x.first_seen_at)}${x.seen_gap_min != null ? ` · 실제 공시는 그 전 ${x.seen_gap_min}분 안` : x.first_check ? ' · 처음 등록 때 본 공시' : ''}`; }
const wLink = (x) => (safeUrl(x.url) ? `<a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener">${esc(x.report_nm)}</a>` : esc(x.report_nm));
function wRow(x) {
  const tag = (x.first_check ? ' <span class="muted">(등록 때 본 공시)</span>' : '') + (x.is_new ? ` ${wTag('새로')}` : '');
  const fix = x.corrected ? ` ${wTag('정정')}` : '';
  let act = '';
  if (x.grade === 1 && x.can_compute) act = `<button class="btn btn-v" type="button" data-calc="${esc(x.rcept_no)}" data-t="${esc(x.ticker)}">숫자로 보기</button>${wDoc(x)}`;
  else if (x.grade === 1) act = '<span class="muted">계산 준비 중</span>';
  else if (x.grade === 2) act = '<span class="muted">가정이 필요한 공시(다음 단계)</span>';
  return `<tr><td class="rs-date" title="${esc(wSeen(x))}">${esc(x.rcept_dt)}</td><td>${esc(x.name || x.ticker)}</td><td>${esc(x.label)}${fix}</td><td>${wLink(x)}${tag}</td><td>${act}</td></tr>`;
}
function wSub(x) {
  return `<tr><td class="rs-date" title="${esc(wSeen(x))}">${esc(x.rcept_dt)}${x.is_new ? ` ${wTag('새로')}` : ''}</td><td>${esc(x.filer || '')}</td><td>${wLink(x)}${x.corrected ? ` ${wTag('정정')}` : ''}${x.first_check ? ' <span class="muted">(등록 때 본 공시)</span>' : ''}</td></tr>`;
}
function wItem(x) {
  if (!x.group) return wRow(x);
  const span = x.from.slice(0, 4) === x.to.slice(0, 4) ? `${x.from}~${x.to.slice(5)}` : `${x.from}~${x.to}`;
  return `<tr><td class="rs-date">${esc(span)}</td><td>${esc(x.name || x.ticker)}</td>
    <td colspan="3"><details><summary>${esc(x.label)} <b>${esc(x.count)}건</b></summary>
    <div class="rs-tbl"><table><thead><tr><th>접수일</th><th>보고자</th><th>보고서</th></tr></thead><tbody>${x.rows.map(wSub).join('')}</tbody></table></div></details></td></tr>`;
}
function wSurge(s) {   // 주가 큰 움직임(v0.39 T3-1) — 이유는 판단하지 않고 같은 날 공시만. 시세 숫자는 엔진이 준 등락률만
  if (!s) return '';
  const st = !s.has_key ? 'KIS 키가 없어 주가 움직임 감지는 쉬고 있어요(엔진 local-env.cmd 의 KIS_APP_KEY·KIS_APP_SECRET).'
    : !s.enabled ? '주가 움직임 감지가 꺼져 있어요(MODU_SURGE=0).'
    : `장중 ${s.minutes}분마다 확인 · 오늘 바로 확인 ${s.checks_today}/${s.daily_cap}번 · KIS 조회 ${s.kis_calls_today}회${s.last_poll ? ` · 마지막 ${wKst(s.last_poll.at)} — ${s.last_poll.message || ''}` : ''}`;
  const pct = (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${Number(v).toFixed(2)}%`);
  const ev = s.events || [];
  const rows = ev.map((e) => `<tr><td class="rs-date">${esc(e.day)}</td><td>${esc(e.name || e.ticker)}</td><td class="n">${pct(e.pct)}</td><td class="n">${e.mkt_pct == null ? '—' : `${esc(e.mkt)} ${pct(e.mkt_pct)}`}</td>
    <td>${e.filings.length ? e.filings.map(wLink).join('<br>') : '<span class="muted">같은 날 공시 없음</span>'}</td></tr>`).join('');
  const okRun = s.has_key && s.enabled;
  return `<details class="rs-fold" open><summary>주가가 크게 움직인 관심회사 · 최근 14일 ${ev.length}건 ${qTip(`${esc(st)}<br><br>${esc(s.note || '')}`, '주가 움직임 감지 설명')}</summary><div>
    ${okRun ? '' : wHint(esc(st))}
    ${rows ? `<div class="rs-tbl"><table><thead><tr><th>거래일</th><th>회사</th><th>전일 대비</th><th>같은 시장 지수</th><th>같은 날 공시</th></tr></thead><tbody>${rows}</tbody></table></div>` : wHint('최근 14일에 크게 움직인 관심회사가 없어요.')}</div></details>`;
}
function wDrawNew() {
  const a = W.ac; const b = a.board; const lr = a.last_run; const u = a.usage;
  const head = '<thead><tr><th>접수일</th><th>회사</th><th>종류</th><th>보고서</th><th></th></tr></thead>';
  const sec = (title, note, items, open) => (items.length
    ? `<details class="rs-fold"${open ? ' open' : ''}><summary>${esc(title)} · ${esc(note)} · ${items.reduce((n, x) => n + (x.count || 1), 0)}건</summary><div>
       <div class="rs-tbl"><table>${head}<tbody>${items.map(wItem).join('')}</tbody></table></div></div></details>` : '');
  const state = !a.has_key ? 'DART 키가 없어 자동 확인을 하지 않아요(엔진 local-env.cmd 에 DART_API_KEY).'
    : !a.enabled ? '자동 확인이 꺼져 있어요(MODU_AUTOCHECK=0). 「지금 확인」은 쓸 수 있어요.'
    : a.running ? `${a.interval_min}분마다 자동 확인 · 다음 확인 ${wKst(a.next_run_at)}` : '자동 확인은 엔진(start.cmd)으로 켰을 때만 돌아요.';
  const last = lr ? `마지막 확인 ${wKst(lr.finished_at || lr.started_at)} · ${esc(lr.status_label)} — ${esc(lr.message || '')}` : '아직 확인한 적이 없어요.';
  const any = b.computable.length + b['상'].length + b['중'].length + b['하'].length;
  const detail = `${esc(state)}<br>${last}<br>오늘 DART 사용 ${u.calls.toLocaleString('ko-KR')} / ${u.limit.toLocaleString('ko-KR')}회${u.docs_paused ? ' · 원문 받기 멈춤' : ''}${u.lists_paused ? ' · 목록 확인 멈춤' : ''}`;
  const healthy = a.has_key && a.enabled && a.running && !u.docs_paused && !u.lists_paused;
  $('#wNew').innerHTML = `<div style="display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap"><div style="flex:1;min-width:240px">
      ${healthy ? `<p class="w-live"><span class="w-dot" aria-hidden="true"></span>자동으로 새 공시를 확인하고 있어요 · 다음 확인 ${esc(wKst(a.next_run_at))} ${qTip(detail, '자동 확인 상태 자세히')}</p>` : wHint(detail)}</div>
      <button class="btn" type="button" id="wCheck">지금 확인</button></div>
    ${wSurge(a.surge)}
    ${any ? sec('숫자로 볼 수 있는 공시', '1·2등급', b.computable, true) + sec(`상 · ${a.tier_note['상']}`, '3등급', b['상'], true)
      + sec(`중 · ${a.tier_note['중']}`, '3등급', b['중'], true) + sec(`하 · ${a.tier_note['하']}`, '3등급 · 접어 둠', b['하'], false)
      + (b['하_more'] ? wHint(`참고 공시 ${esc(b['하_more'])}줄은 더 있어요(오래된 것부터 생략).`) : '')
      : wHint(`관심회사의 최근 ${esc(a.window_days || 14)}일 공시가 아직 없어요.`)}
    <p class="muted" style="font-size:13px;margin-top:8px">등급은 어떻게 나누나요? ${qTip(`${esc(a.note)} 등급은 제목만 보고 나눈 것이고, 좋다·나쁘다를 뜻하지 않아요.`, '등급 설명')}</p>`;
  $('#wCheck').onclick = async () => {
    const btn = $('#wCheck'); btn.disabled = true; btn.textContent = '확인하는 중…';
    try {   // 뒤에서 돌리고 2초마다 끝났는지 되묻는다(최대 5분)
      await api('/api/watch/autocheck/run?background=1', { method: 'POST' });
      let s = null;
      for (let i = 0; i < 150; i += 1) {
        await new Promise((ok) => setTimeout(ok, 2000));
        s = await api('/api/watch/autocheck');
        if (!s.checking) break;
        if ($('#wCheck')) $('#wCheck').textContent = `확인하는 중… ${(i + 1) * 2}초`;
      }
      const l = s && s.last_run;
      toast(s && s.checking ? '아직 확인하고 있어요. 조금 뒤 이 화면을 다시 열어 주세요.' : l ? `${l.status_label}: ${l.message || ''}` : '확인을 마쳤어요.');
    } catch (e) { toast(e.message); }
    await wLoadNew().catch((e) => toast(e.message));
  };
  $('#wNew').querySelectorAll('[data-calc]').forEach((btn) => { btn.onclick = async () => {
    btn.disabled = true;
    try { await api('/api/watch/fetch', { method: 'POST', body: { ticker: btn.dataset.t, rcept_no: btn.dataset.calc } }); wRunFiling(btn.dataset.t, btn.dataset.calc); }
    catch (e) { toast(e.message); btn.disabled = false; }
  }; });
}

/* ---------- 연구용 데이터: KIS 현재가 · 컨센서스 (엔진 v0.39.2, PM 2026-11-15) ----------
   엔진 스위치(MODU_SHOW_QUOTES·MODU_SHOW_CONSENSUS)가 켜져 있을 때만 보인다. 「연구용(계약 전)」 표시를 숨기지 않는다.
   시세는 회사 이름 옆에만 — 답 카드·근거 확인서에는 넣지 않는다. 오르내림을 색으로 나타내지 않는다(기호·숫자만). */
let rdFlags = null;
async function rdFlagsGet() { if (!rdFlags) { try { rdFlags = await api('/api/research/flags'); } catch (e) { rdFlags = { quotes: false, consensus: false }; } } return rdFlags; }
const rdHm = (iso) => { const d = new Date(iso); if (isNaN(d)) return ''; const k = new Date(d.getTime() + 9 * 3600 * 1000).toISOString(); return k.slice(11, 16); };
async function showQuote(t, el) {
  if (!el || !(await rdFlagsGet()).quotes) return;
  let q; try { q = await api(`/api/quote/${encodeURIComponent(t)}`); } catch (e) { return; }
  if (!q.enabled) return;
  const old = el.querySelector('.rd-quote'); if (old) old.remove();
  const pct = q.pct == null ? '' : ` · 전일 대비 ${q.pct > 0 ? '▲ +' : q.pct < 0 ? '▼ ' : ''}${Number(q.pct).toFixed(2)}%`;
  el.insertAdjacentHTML('beforeend', q.available
    ? `<span class="chip rd-quote" title="${esc(q.label)} — ${esc(q.note)}">현재가 ${Number(q.price).toLocaleString('ko-KR')}원${pct} · ${esc(rdHm(q.as_of))} · 연구용</span>`
    : `<span class="chip rd-quote" title="${esc(q.note)}">시세 없음 · 연구용</span>`);
}
const rdMoney = (mn) => { const v = Number(mn); if (!isFinite(v)) return '—'; return Math.abs(v) >= 1e6 ? `${(v / 1e6).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}조 원` : `${(v / 100).toLocaleString('ko-KR', { maximumFractionDigits: 0 })}억 원`; };
/* v0.39.35 회사 바꾸기(컨센서스 등 탭 안에서): 질문하기와 같은 「고른 회사」(S.company · 저장)를 바꾼다 — 다른 탭도 같은 회사로 이어짐 */
function coSwitchHtml() {
  return `<section class="co-sw" data-keep-lines><div class="co-sw-now"><span class="muted">지금 보는 회사</span><strong>${esc(S.company.name)}</strong><span class="num muted">${esc(S.company.ticker)}</span></div>
    <div class="co-sw-box"><i class="ti ti-search" aria-hidden="true"></i><input id="cs-q" type="search" autocomplete="off" placeholder="다른 회사 이름 또는 종목코드 (예: 현대차, 000660)" aria-label="회사 바꾸기"><ul id="cs-list" class="co-sw-list" hidden></ul></div>
    <div class="co-sw-recent" id="cs-recent"></div></section>`;
}
function bindCoSwitch(after) {
  const q = $('#cs-q'), list = $('#cs-list');
  const pick = (t, n) => { const prev = S.company; S.company = { ticker: t, name: n }; Store.set(KEY('company'), S.company);
    const r = Store.get(KEY('coRecent'), []).filter((x) => x.ticker !== t && x.ticker !== prev.ticker); r.unshift({ ticker: t, name: n }, prev); Store.set(KEY('coRecent'), r.slice(0, 6)); after(); };
  const recent = Store.get(KEY('coRecent'), []).filter((x) => x.ticker !== S.company.ticker).slice(0, 5);
  $('#cs-recent').innerHTML = recent.length ? `<span class="muted">최근 본 회사</span>${recent.map((x) => `<button type="button" data-t="${esc(x.ticker)}" data-n="${esc(x.name)}">${esc(x.name)}</button>`).join('')}` : '';
  $('#cs-recent').onclick = (e) => { const b = e.target.closest('button[data-t]'); if (b) pick(b.dataset.t, b.dataset.n); };
  q.addEventListener('input', async () => {
    const v = q.value.trim(); if (!v) { list.hidden = true; return; }
    let u; try { u = await ensureUniverse(); } catch (e) { list.hidden = false; list.innerHTML = `<li>${errBox(e)}</li>`; return; }
    const hit = u.companies.filter((c) => c.name.includes(v) || c.ticker.startsWith(v)).slice(0, 12);
    list.hidden = false;
    list.innerHTML = hit.length ? hit.map((c) => `<li><button type="button" data-t="${esc(c.ticker)}" data-n="${esc(c.name)}"><b>${esc(c.name)}</b><span class="num muted">${esc(c.ticker)}</span><span class="muted">${esc(c.krx_sector || c.market || '')}</span></button></li>`).join('')
      : '<li class="rs-empty">검색 결과 없음 · 230개 회사만 지원</li>';
  });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = list.querySelector('button[data-t]'); if (b) { e.preventDefault(); pick(b.dataset.t, b.dataset.n); } } if (e.key === 'Escape') list.hidden = true; });
  list.addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (b) pick(b.dataset.t, b.dataset.n); });
  document.addEventListener('click', (e) => { if (!e.target.closest('.co-sw-box')) list.hidden = true; }, { once: true });
}
async function viewConsensus() {
  crumbs(-1); tab('#/consensus');
  view().innerHTML = `<section class="rs-head"><h2>컨센서스 (연구용)</h2><p>증권사들이 이 회사 실적을 어떻게 보는지 · 기준 ${esc(fmtCut(cutoff()))}</p></section>
    ${coSwitchHtml()}<div id="rdC" class="rs-view"><div class="rs-empty">불러오는 중…</div></div>`;
  bindCoSwitch(() => viewConsensus());
  let c; try { c = await api(`/api/consensus/${encodeURIComponent(S.company.ticker)}?${qs({ cutoff: cutoff() })}`); } catch (e) { $('#rdC').innerHTML = errBox(e); return; }
  if (!c.enabled) { $('#rdC').innerHTML = `<div class="rs-box unk"><p>${esc(c.note)}</p></div>`; return; }
  const key = (r) => `${r.fiscal_year}|${r.metric}`;
  const prov = {}; c.provider.forEach((r) => { (prov[key(r)] = prov[key(r)] || []).push(r); });
  const MO = { revenue: 0, operatingProfit: 1, netIncome: 2 };   // v0.39.22 연도 안에서 매출액 → 영업이익 → 순이익 순
  const keys = [...new Set(c.broker.map(key).concat(c.provider.map(key)))].sort((a, b) => { const [ya, ma] = a.split('|'), [yb, mb] = b.split('|'); return ya.localeCompare(yb) || (MO[ma] ?? 9) - (MO[mb] ?? 9) || ma.localeCompare(mb); });
  const bro = Object.fromEntries(c.broker.map((r) => [key(r), r]));
  const rows = keys.map((k) => {
    const [fy, m] = k.split('|'); const b = bro[k]; const ps = prov[k] || [];
    const label = (b && b.metric_label) || (ps[0] && ps[0].metric_label) || m;
    return `<tr><td class="rs-date">${esc(fy)}</td><td>${esc(label)}</td>
      <td>${b ? `<b>${esc(rdMoney(b.median_mn))}</b><div class="muted" style="font-size:12px">범위 ${esc(rdMoney(b.min_mn))} ~ ${esc(rdMoney(b.max_mn))} · 보고서 ${esc(b.n)}곳 · <span class="rs-date">${esc(b.date)}</span>${b.thin ? ' · 3곳 미만이라 추이로 보지 마세요' : ''}</div>` : '<span class="muted">승인된 보고서 없음</span>'}</td>
      <td>${ps.length ? ps.map((p) => `<b>${esc(rdMoney(p.value_mn))}</b> <span class="muted" style="font-size:12px">${esc(p.provider)}${p.n_estimates != null ? ` · 추정 ${esc(p.n_estimates)}곳` : ''} · <span class="rs-date">${esc(p.as_of)}</span></span>`).join('<br>') : '<span class="muted">계약 전 — 없음</span>'}</td></tr>`;
  }).join('');
  $('#rdC').innerHTML = `<div class="rs-bound" data-keep-lines><span>연구용</span><span>공식 컨센서스 아님</span><span>사고팔라는 판단 아님</span>${qTip(`<b>이 화면이 아닌 것</b><br>${esc(c.note)}`, '이 화면이 아닌 것 자세히')}</div>
    <div id="rdFigs"></div>
    ${rows ? `<details class="rs-fold" id="rdTblFold"><summary>표로 보기 (숫자·② 정식 데이터 칸)</summary><div class="rs-tbl"><table><thead><tr><th>연도</th><th>항목</th><th>① 증권사 보고서 집계(앱 계산)</th><th>② 정식 데이터(계약 뒤 파일)</th></tr></thead><tbody>${rows}</tbody></table></div></details>`
      : '<div class="rs-empty">이 회사는 아직 승인된 증권사 보고서도, 정식 데이터 파일도 없어요.</div>'}
    <details class="rs-fold"><summary>정식 데이터 파일 넣는 법</summary><div>
      <p class="muted" style="font-size:13px">계약한 곳에서 받은 자료를 아래 칸 이름의 CSV로 저장해 엔진 옆 <span class="rs-date">_sources/consensus/</span> 폴더에 넣으면 이 화면 ②칸에 바로 나와요. 값은 백만원 단위 정수, 날짜는 YYYY-MM-DD, 항목은 revenue·operatingProfit·netIncome.</p>
      <p class="rs-date" style="font-size:13px">${esc(c.provider_format)}</p>
      <p class="muted" style="font-size:13px">지금 들어 있는 파일: ${c.provider_files.length ? c.provider_files.map(esc).join(', ') : '없음'}</p>
      ${c.provider_problems.length ? `<ul class="muted" style="font-size:13px;padding-left:20px">${c.provider_problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}</div></details>
    <div class="rs-ai"><span>AI 모델 호출</span><span class="n">${esc(c.model_calls ?? 0)}회</span></div>`;
  // v0.39.22 그림(매출액 → 영업이익). 그림이 없거나 실패하면 표를 펼쳐 둔다
  let drawn = false;
  if (window.RFig && window.RFig.consensus && c.broker.length) { try { window.RFig.consensus($('#rdFigs'), c.broker, { asOf: c.broker.map((b) => b.date).filter(Boolean).sort().pop() /* v0.39.35 가장 최근 집계일 */ }); drawn = !!$('#rdFigs svg'); } catch (e) { drawn = false; } }
  if (!drawn) { const f = $('#rdTblFold'); if (f) f.open = true; }
}

/* ---------- 여러 회사 한꺼번에 + 엑셀 (PM 2026-11-15) ----------
   같은 질문 카드를 여러 회사에 차례로 실행(엔진은 한 번에 하나 — 바쁘면 기다렸다 다시) → 핵심 숫자 비교표 → 엑셀(.xlsx).
   엑셀: 「비교표」(회사×핵심 숫자) · 「모든 숫자와 출처」(값 종류·계산 단계·원문 제목·주소·실행 번호) · 「안내」.
   엔진이 준 글자·값을 그대로 옮기고 새로 계산하지 않는다. 판단(사라·팔아라) 없음. */
const BT = { running: false, stop: false, results: [] };
const BT_CARDS = ['earnings', 'events', 'holders', 'price', 'macro', 'relations', 'forecasts', 'edi', 'nowcast'];
const btSleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const btLabel = (it, name) => String(it.label || '').replace(name || '', '').trim() || String(it.label || '');
async function viewBatch() {
  crumbs(-1); tab('#/batch');
  let wl = []; try { wl = (await api('/api/watch')).rows || []; } catch (e) { /* 관심회사가 없어도 됨 */ }
  view().innerHTML = `<section class="rs-head"><h2>여러 회사 한꺼번에</h2><p>같은 질문 카드를 여러 회사에 차례로 → 핵심 숫자 비교표 → 엑셀 · 기준 ${esc(fmtCut(cutoff()))}</p></section>
    <section class="card" style="display:flex;flex-direction:column;gap:12px">
      <div class="rs-actions"><label class="rs-label" for="bt-card" style="margin:0">질문 카드</label>
        <select class="rs-input" style="width:auto" id="bt-card">${BT_CARDS.map((c) => `<option value="${c}">${esc(CARD[c] || c)}</option>`).join('')}</select></div>
      <div><label class="rs-label" for="bt-cos">회사 (종목코드 또는 이름, 쉼표·줄바꿈으로 · 최대 30곳)</label>
        <textarea class="rs-input" id="bt-cos" rows="5" style="width:100%;min-height:120px;font-size:16px;line-height:1.6" placeholder="예: 005930, 000660, 현대차">${esc(wl.map((r) => r.ticker).join(', ') || S.company.ticker)}</textarea>
        <p class="muted" style="font-size:13px">${wl.length ? `관심회사 ${wl.length}곳을 넣어 두었어요.` : '관심회사가 없어 지금 고른 회사만 넣어 두었어요.'} 기준 날짜는 「질문하기」에서 바꿔요.</p></div>
      <div class="rs-actions"><button class="btn btn-v" type="button" id="bt-go">한꺼번에 실행</button><button class="btn" type="button" id="bt-stop" disabled>멈추기</button>
        <button class="btn" type="button" id="bt-xlsx" ${BT.results.length ? '' : 'disabled'}>엑셀로 받기</button></div>
    </section>
    <div id="bt-out" class="rs-view">${BT.results.length ? '' : '<div class="rs-empty">아직 실행하지 않았어요.</div>'}</div>`;
  if (BT.results.length) btDraw();
  $('#bt-go').onclick = btRun;
  $('#bt-stop').onclick = () => { BT.stop = true; };
  $('#bt-xlsx').onclick = btXlsx;
}
async function btResolve(text) {
  const u = await ensureUniverse();
  const out = []; const miss = [];
  text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).forEach((s) => {
    const hit = u.companies.find((c) => c.ticker === s.padStart(6, '0')) || u.companies.find((c) => c.name === s) || u.companies.filter((c) => c.name.includes(s))[0];
    if (hit && !out.find((x) => x.ticker === hit.ticker)) out.push({ ticker: hit.ticker, name: hit.name }); else if (!hit) miss.push(s);
  });
  return { list: out.slice(0, 30), miss };
}
async function btRunOne(card, co) {
  let r = null;
  for (let i = 0; i < 40 && !r; i += 1) {   // 엔진이 다른 일을 하는 중(409)이면 3초씩 기다렸다 다시
    try { r = await api('/api/easy/run', { method: 'POST', body: { card, company: co.ticker, cutoff: cutoff() } }); }
    catch (e) { if (e.status !== 409) throw e; await btSleep(3000); }
  }
  if (!r) throw new Error('엔진이 계속 바빠서 실행하지 못했어요');
  let a = null;
  for (let i = 0; i < 90; i += 1) {
    await btSleep(1000);
    a = await api(`/api/easy/answer/${r.id}`);
    if (!['queued', 'running'].includes(a.status)) break;
  }
  return { ...co, run_id: r.id, answer: a };
}
async function btRun() {
  if (BT.running) return;
  const card = $('#bt-card').value;
  const { list, miss } = await btResolve($('#bt-cos').value);
  if (!list.length) { toast('회사를 찾지 못했어요. 종목코드나 이름을 확인해 주세요.'); return; }
  BT.running = true; BT.stop = false; BT.card = card; BT.cutoff = cutoff(); BT.results = [];
  $('#bt-go').disabled = true; $('#bt-stop').disabled = false; $('#bt-xlsx').disabled = true;
  $('#bt-out').innerHTML = `${miss.length ? `<div class="rs-box unk"><p>찾지 못한 이름: ${miss.map(esc).join(', ')}</p></div>` : ''}<div class="rs-empty" id="bt-prog">0 / ${list.length}곳</div><div id="bt-table"></div>`;
  for (let i = 0; i < list.length && !BT.stop; i += 1) {
    $('#bt-prog').textContent = `${i + 1} / ${list.length}곳 — ${list[i].name} 실행 중…`;
    try { BT.results.push(await btRunOne(card, list[i])); } catch (e) { BT.results.push({ ...list[i], error: e.message }); }
    btDraw();
  }
  $('#bt-prog').textContent = BT.stop ? `멈춤 — ${BT.results.length} / ${list.length}곳까지` : `끝 — ${list.length}곳`;
  BT.running = false; $('#bt-go').disabled = false; $('#bt-stop').disabled = true; $('#bt-xlsx').disabled = !BT.results.length;
}
function btCols() {
  const cols = [];
  BT.results.forEach((r) => (r.answer?.key || []).forEach((it) => { const l = btLabel(it, r.name); if (!cols.includes(l)) cols.push(l); }));
  return cols;
}
function btDraw() {
  const cols = btCols();
  if (window.RFig && window.RFig.batch) {   // v0.39.18 읽기 쉬운 비교표 (research_figs.js). 없으면 아래 예전 표
    return window.RFig.batch($('#bt-table') || $('#bt-out'), BT, cols, { label: btLabel, cardName: CARD[BT.card] || BT.card, cutText: fmtCut(BT.cutoff) });
  }
  const cell = (r, l) => { const it = (r.answer?.key || []).find((x) => btLabel(x, r.name) === l); return it ? `${esc(it.text)}<div class="muted" style="font-size:11px">${esc(it.tier_label || '')}</div>` : '<span class="muted">—</span>'; };
  const box = $('#bt-table') || $('#bt-out');
  box.innerHTML = `<div class="rs-tbl"><table><thead><tr><th>회사</th><th>상태</th>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}<th></th></tr></thead><tbody>
    ${BT.results.map((r) => `<tr><td><b>${esc(r.name)}</b><div class="muted rs-date" style="font-size:12px">${esc(r.ticker)}</div></td>
      <td>${r.error ? `<span class="muted">${esc(r.error)}</span>` : esc(r.answer.status === 'succeeded' ? '완료' : r.answer.status === 'partial' ? '일부 보류' : r.answer.status)}</td>
      ${cols.map((c) => `<td>${r.error ? '—' : cell(r, c)}</td>`).join('')}
      <td>${r.run_id ? `<a class="btn" href="#/answer/${esc(r.run_id)}">답 카드</a>` : ''}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted" style="font-size:13px">질문: ${esc(CARD[BT.card] || BT.card)} · 기준 ${esc(fmtCut(BT.cutoff))} · 칸은 각 회사 답 카드의 「핵심 숫자」 · 엔진이 준 글자 그대로 · AI 모델 호출 0회</p>`;
}
async function btXlsx() {
  const cols = btCols();
  const num = (it) => { const v = Number(it.value); return it.value != null && it.value !== '' && isFinite(v) ? v : it.text; };
  const head = ['회사', '종목코드', '상태', ...cols.flatMap((c) => [c, `${c} 단위`]), '실행 번호'];
  const rows1 = [head, ...BT.results.map((r) => {
    const its = r.answer?.key || [];
    return [r.name, r.ticker, r.error ? `실패: ${r.error}` : r.answer.status, ...cols.flatMap((c) => { const it = its.find((x) => btLabel(x, r.name) === c); return it ? [num(it), it.unit || ''] : ['', '']; }), r.run_id || ''];
  })];
  const rows2 = [['회사', '종목코드', '항목', '값', '단위', '보이는 글자', '값 종류', '계산 단계', '계산 방법', '원문 제목', '원문 주소', '실행 번호']];
  BT.results.forEach((r) => (r.answer?.items || []).forEach((it) => rows2.push([r.name, r.ticker, btLabel(it, r.name), num(it), it.unit || '', it.text, it.kind_label, it.node_name, it.formula || '', it.source?.title || '', it.source?.url || '', r.run_id])));
  const rows3 = [['안내'], [`질문 카드: ${CARD[BT.card] || BT.card}`], [`기준 날짜: ${fmtCut(BT.cutoff)}`], [`만든 때: ${new Date().toLocaleString('ko-KR')}`],
    ['모든 값은 모두의리서치 엔진 답 카드의 값을 그대로 옮긴 것입니다(새 계산 없음).'], ['「실행 번호」로 근거 리서치에서 답 카드·근거 확인서를 다시 열 수 있습니다.'],
    ['사거나 팔라는 판단이 아닙니다. 「값 종류」에서 사실·계산·추정을 구분해 보세요.']];
  try {
    const r = await fetch('/export/xlsx/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ filename: `모두의리서치_${CARD[BT.card] || BT.card}_${BT.results.length}곳`, sheets: [{ name: '비교표', rows: rows1 }, { name: '모든 숫자와 출처', rows: rows2 }, { name: '안내', rows: rows3 }] }) });
    if (!r.ok) throw new Error(`엑셀 만들기 실패 (${r.status})`);
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: `모두의리서치_${CARD[BT.card] || BT.card}_${BT.results.length}곳.xlsx` });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) { toast(e.message); }
}

/* ---------- 보고서 초안 · 근거 고정 (엔진 v0.39.4, PM 2026-11-15) ----------
   답 카드의 줄들만 재료로, 문장마다 [E번호] 근거를 단 초안. 근거에 없는 숫자·판단 표현 문장은 엔진이 빼고 이유를 알려 준다.
   AI 길잡이가 켜져 있으면 AI 초안(하루 한도에 셈), 꺼져 있으면 규칙 초안(AI 호출 0회). 저장하지 않음 — 복사해서 씀. */
let DR = null;
async function draftMake(id) {
  const box = $('#draft-out'); const useAi = guideOn();
  box.innerHTML = `<div class="rs-empty">${useAi ? 'AI가 근거 줄만 보고 초안을 쓰는 중…(10~30초)' : '규칙으로 초안을 만드는 중…'}</div>`;
  $('#draft-go').disabled = true;
  try { DR = await api('/api/report/draft', { method: 'POST', body: { run_id: id, use_model: useAi } }); }
  catch (e) { box.innerHTML = errBox(e); $('#draft-go').disabled = false; return; }
  $('#draft-go').disabled = false; $('#draft-copy').disabled = false;
  const ev = Object.fromEntries((DR.evidence || []).map((e) => [e.id, e]));
  const cite = (t) => esc(t).replace(/\[E(\d+)\]/g, (m, n) => (ev[n] ? `<sup><span class="chip" title="${esc(`E${n} · ${ev[n].kind} — ${ev[n].text}${ev[n].source ? ` (${ev[n].source})` : ''}`)}">E${n}</span></sup>` : m));
  const ai = DR.mode === 'model';
  box.innerHTML = `<div class="rs-box ${ai ? 'not' : 'unk'}" style="margin-top:10px">
      <p>${ai ? `<span class="chip chip-ai">AI 작성 · ${esc(DR.model || '')}</span>` : '<span class="chip">규칙 초안 · AI 호출 0회</span>'} ${DR.why ? `<span class="muted">${esc(DR.why)}</span>` : ''}${!useAi ? ' <span class="muted">AI 초안은 아래 「AI 길잡이」를 켜면 써요.</span>' : ''}</p>
      ${(DR.sentences || []).map((s) => (s.heading ? `<h3 style="font-size:15px;margin-top:8px">${esc(s.text.replace(/^#+\s*/, ''))}</h3>` : `<p>${cite(s.text)}</p>`)).join('')}
    </div>
    ${(DR.dropped || []).length ? `<details class="rs-fold"><summary>검사에서 뺀 문장 ${DR.dropped.length}개</summary><div><ul style="padding-left:20px">${DR.dropped.map((d) => `<li><span class="muted">${esc(d.why)}</span> — ${esc(d.text)}</li>`).join('')}</ul></div></details>` : ''}
    <details class="rs-fold"><summary>근거 줄 ${(DR.evidence || []).length}개</summary><div><ol style="padding-left:24px;font-size:13px">${(DR.evidence || []).map((e) => `<li value="${e.id}"><span class="muted">${esc(e.kind)}</span> ${esc(e.text)}${e.source ? ` <span class="muted">(${esc(e.source)})</span>` : ''}</li>`).join('')}</ol></div></details>
    <p class="muted" style="font-size:12px">ⓘ ${esc(DR.notice || '')}</p>`;
  if (DR.ai_usage && $('#ai-left')) $('#ai-left').textContent = aiLeftText(DR.ai_usage);
}
function draftCopy() {
  if (!DR) return;
  const text = `${DR.draft_md}\n\n[근거]\n${(DR.evidence || []).map((e) => `[E${e.id}] ${e.text}${e.source ? ` (${e.source})` : ''}`).join('\n')}\n\n${DR.notice}`;
  navigator.clipboard.writeText(text).then(() => toast('초안과 근거를 글로 복사했어요.'), () => toast('복사하지 못했어요.'));
}

function route() {
  const h = location.hash || '#/';
  if (!h.startsWith('#/')) return;   // 「본문으로 건너뛰기」(#main) 같은 주소는 화면을 바꾸지 않음
  const [, a, b] = h.split('/');
  window.scrollTo(0, 0);
  if (a === 'run' && b) return viewRun(b);
  if (a === 'answer' && b) return viewAnswer(b);
  if (a === 'compare' && b && h.split('/')[3]) return viewCompare(b, h.split('/')[3]);
  if (a === 'watch') return viewWatch();   // 관심회사 공시함
  if (a === 'batch') return viewBatch();   // 여러 회사 한꺼번에 + 엑셀
  if (a === 'consensus') return viewConsensus();   // 연구용 데이터: 컨센서스
  if (a === 'journal') return viewJournal();
  if (a === 'reaction') return viewReaction();
  if (a === 'attention') return viewAttention();
  if (a === 'verify') return viewVerify();
  if (a === 'recent') return viewRecent();
  if (a === 'learn') return viewLearn();
  if (a === 'how') return viewHow();
  return viewHome();
}
window.addEventListener('hashchange', route);
// 공통 화면 틀(layout.js)이 그려진 뒤 시작. 앱을 열면 GET 한 번으로 엔진 쿠키(mrn_owner·mrn_csrf)를 받는다
document.addEventListener('DOMContentLoaded', () => { api('/api/health').catch(() => {}).finally(route); });
})();
