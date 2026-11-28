// v0.39.48 새 메뉴(IA)용 근거 리서치 화면 다듬기 — PM 2026-11-19 시안 승인 (시안: static/pages/ia-preview.html의 enhance 그대로 옮김)
// 원칙: research.js는 고치지 않고, 화면이 그려진 뒤 배치·이름·안내만 덧입힘. 엔진 API는 기존 것만 씀(/api/watch, /api/universe).
// 옛 메뉴(html[data-menu="old"])에서는 아무것도 하지 않음 → 「옛 메뉴로 보기」 = 예전 화면 그대로.
// - 질문하기: 회사 입력칸을 위로·크게, ☆ 관심회사 줄(추가·빼기·꼬리표로 바로 고르기)
// - 여러 회사 한꺼번에: 꼬리표 상자 + 자동완성 + 빠른 넣기(관심회사·최근 본 회사·같은 업종·업종 고르기), 최대 30곳
// - 답 화면: 「🔍 이 답 검산하기」 단추 (확인하기 메뉴를 빼고 필요한 순간에)
// - 내 예상 채점·관심회사 새 소식: 쉬운 이름, 비어 있을 때 3단계 따라하기 · 검산 화면 문구
(() => {
'use strict';
if (document.documentElement.dataset.menu === 'old') return;
const d = document;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const st = d.createElement('style');
  st.textContent = `.xbig{border:2px solid #E7B6CC!important;box-shadow:0 6px 20px rgba(176,48,110,.10)!important;padding:22px 24px!important}
    .xbig .rs-label[for="co-q"]{font-size:21px;font-weight:800;color:#12152B;display:block;margin-bottom:10px}
    .xbig #co-q{font-size:19px;height:60px;border:2px solid #B0306E;border-radius:14px;padding:0 18px}
    .xbig #co-q:focus{outline:none;box-shadow:0 0 0 4px #FBEAF2}
    body.xask #top form.search{visibility:hidden}
    .xwatch{margin-top:16px;padding-top:14px;border-top:1px dashed #E7B6CC;display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:14px}
    .xwatch .xw-l{font-weight:800;color:#12152B;margin-right:4px}
    .xwatch .xw-star{border:1.5px solid #E9A23B;background:#FFF7E8;color:#8A5A00;border-radius:999px;padding:6px 14px;font:inherit;font-weight:700;cursor:pointer}
    .xwatch .xw-star.on{background:#E9A23B;color:#fff}
    .xwatch .xw-chip{border:1px solid #E4E6F0;background:#fff;border-radius:999px;padding:5px 12px;font:inherit;font-size:13px;cursor:pointer}
    .xwatch .xw-chip:hover,.xwatch .xw-chip.cur{border-color:#B0306E;color:#8E2257;background:#FBEAF2}
    .xwatch .xw-sp{flex:1}
    .xwatch .xw-go{color:#8E2257;font-weight:700;text-decoration:none;cursor:pointer;background:none;border:0;font:inherit;font-size:13px}
    .xbt{display:flex;flex-direction:column;gap:10px}
    .xbt-box{display:flex;flex-wrap:wrap;gap:8px;align-items:center;border:2px solid #E7B6CC;border-radius:14px;padding:10px 12px;background:#fff;min-height:58px;position:relative}
    .xbt-box:focus-within{border-color:#B0306E;box-shadow:0 0 0 4px #FBEAF2}
    .xbt-chip{display:inline-flex;align-items:center;gap:6px;background:#FBEAF2;color:#8E2257;border-radius:999px;padding:5px 6px 5px 12px;font-weight:700;font-size:14px}
    .xbt-chip small{color:#B0306E;font-weight:500}
    .xbt-chip button{border:0;background:#fff;color:#8E2257;width:22px;height:22px;border-radius:50%;cursor:pointer;font-size:13px;line-height:1}
    .xbt-in{flex:1;min-width:220px;border:0;outline:none;font:inherit;font-size:16px;padding:6px 4px}
    .xbt-sug{position:absolute;left:10px;right:10px;top:100%;margin-top:4px;background:#fff;border:1px solid #E4E6F0;border-radius:12px;box-shadow:0 10px 24px rgba(18,21,43,.12);list-style:none;padding:6px;z-index:20;max-height:260px;overflow:auto}
    .xbt-sug li{padding:8px 10px;border-radius:8px;cursor:pointer;display:flex;justify-content:space-between}
    .xbt-sug li:hover,.xbt-sug li.on{background:#FBEAF2}
    .xbt-sug small{color:#62678A}
    .xbt-quick{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:14px}
    .xbt-quick b{color:#12152B;margin-right:2px}
    .xbt-quick button,.xbt-quick select{border:1px solid #E4E6F0;background:#fff;border-radius:999px;padding:6px 12px;font:inherit;font-size:13.5px;cursor:pointer}
    .xbt-quick button:hover{border-color:#B0306E;color:#8E2257;background:#FBEAF2}
    .xbt-cnt{margin-left:auto;font-size:13px;color:#62678A}
    .xg{background:linear-gradient(180deg,#FFF 0,#FBF8FD 100%);border:1px solid #E7B6CC;border-radius:18px;padding:20px 22px;margin:4px 0 16px}
    .xg h3{margin:0 0 4px;font-size:18px}.xg>p{margin:0 0 14px;color:#62678A;font-size:14px}
    .xg ol{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
    .xg li{background:#fff;border:1px solid #E4E6F0;border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:6px}
    .xg li .n{width:28px;height:28px;border-radius:50%;background:#B0306E;color:#fff;font-weight:800;display:grid;place-items:center;font-size:14px}
    .xg li b{font-size:15px}.xg li small{color:#62678A;font-size:13px;line-height:1.5}
    .xg li button{margin-top:auto;align-self:flex-start;border:0;background:#B0306E;color:#fff;border-radius:999px;padding:7px 14px;font:inherit;font-size:13.5px;font-weight:700;cursor:pointer}
    .xg li button:hover{background:#8E2257}.xg li.wait{background:#F7F7FB}
    @media (max-width:900px){.xg ol{grid-template-columns:1fr}}`;
  d.head.appendChild(st);
  const fix = () => {
    const q = d.getElementById('co-q');
    d.body.classList.toggle('xask', !!q);
    if (!q) return;
    const card = q.closest('section.card'), head = d.querySelector('.rs-head');
    if (card && head && head.nextElementSibling !== card) head.after(card);
    if (card && !card.classList.contains('xbig')) {
      card.classList.add('xbig');
      const lab = card.querySelector('.rs-label[for="co-q"]'); if (lab) lab.textContent = '🏢 어느 회사가 궁금하세요?';
      q.placeholder = '회사 이름이나 종목코드 (예: 삼성전자, 005930)';
    }
  };
  const w = window; let list = null, sig = '', busy = false;
  // research.js는 (() => { … })() 안에 있어 S·api·Store를 밖에서 못 씀 → 같은 규칙(쿠키 mrn_csrf·localStorage rs:*)으로 직접 처리
  const xget = (k, fb) => { try { return JSON.parse(w.localStorage.getItem(k)) ?? fb; } catch (e) { return fb; } };
  const xcur = () => { const n = d.querySelector('#co-picked strong'), t = d.querySelector('#co-picked .num');
    if (n && t && t.textContent.trim()) return { ticker: t.textContent.trim(), name: n.textContent.trim() }; return xget('rs:company', null); };
  const xapi = async (path, opt = {}) => { const m = d.cookie.match(/(?:^|; )mrn_csrf=([^;]+)/);
    const o = { method: opt.method || 'GET', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin' };
    if (o.method !== 'GET') o.headers['X-CSRF-Token'] = m ? m[1] : '';
    if (opt.body !== undefined) o.body = JSON.stringify(opt.body);
    const r = await w.fetch(path, o); let j = null; try { j = await r.json(); } catch (e) { /* 몸통 없음 */ }
    if (!r.ok) throw new Error((j && typeof j.detail === 'string') ? j.detail : `요청 실패 (${r.status})`); return j; };
  async function drawWatch(force) {   // 관심회사: 엔진의 기존 /api/watch 그대로(공시함과 같은 목록)
    const card = d.querySelector('.xbig'); if (!card || busy) return;
    busy = true;
    try {
      if (list === null || force) { try { list = (await xapi('/api/watch')).rows || []; } catch (e) { list = []; } }
      const cur = xcur();
      const s2 = (cur && cur.ticker) + '|' + list.map((x) => x.ticker).join(',');
      let row = card.querySelector('.xwatch');
      if (row && s2 === sig) return;
      sig = s2;
      if (!row) { row = d.createElement('div'); row.className = 'xwatch'; card.appendChild(row); }
      const on = !!(cur && list.some((x) => x.ticker === cur.ticker));
      row.innerHTML = `${cur ? `<button class="xw-star ${on ? 'on' : ''}" data-star="${esc(cur.ticker)}">${on ? '★ 관심회사' : '☆ 관심회사에 추가'}</button>` : ''}
        <span class="xw-l">⭐ 내 관심회사 ${list.length}</span>
        ${list.length ? list.map((x) => `<button class="xw-chip ${cur && cur.ticker === x.ticker ? 'cur' : ''}" data-pick="${esc(x.ticker)}" data-n="${esc(x.name)}">${esc(x.name)}</button>`).join('') : '<span style="color:#62678A">아직 없어요 · 회사를 고른 뒤 ☆를 누르세요</span>'}
        <span class="xw-sp"></span><button class="xw-go" data-mng>관심회사 새 소식에서 관리 ›</button>`;
      row.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = () => {
        try { w.localStorage.setItem('rs:company', JSON.stringify({ ticker: b.dataset.pick, name: b.dataset.n })); } catch (e) { /* 건너뜀 */ }
        location.hash = '#/'; location.reload();   // research.js의 고른 회사(S.company)는 처음 열 때 읽으므로 다시 엶
      }));
      const st = row.querySelector('[data-star]');
      if (st) st.onclick = async () => {
        try { const r = await xapi(on ? '/api/watch/remove' : '/api/watch', { method: 'POST', body: { ticker: st.dataset.star } }); list = r.rows || []; sig = ''; drawWatch(); }
        catch (e) { alert(e.message || '관심회사를 바꾸지 못했어요'); }
      };
      const mg = row.querySelector('[data-mng]'); if (mg) mg.onclick = () => { location.hash = '#/watch'; };
    } finally { busy = false; }
  }
  // 여러 회사 한꺼번에: 꼬리표 상자 + 자동완성 + 빠른 추가(관심회사·최근 본 회사·같은 업종·업종 고르기). 실제 입력은 원래 칸(#bt-cos)에 그대로 넣음
  let U = null;
  async function batchFix() {
    const ta = d.getElementById('bt-cos'); if (!ta || ta.dataset.x) return;
    ta.dataset.x = '1';
    if (!U) { try { U = (await (await w.fetch('/api/universe', { credentials: 'same-origin' })).json()).companies || []; } catch (e) { U = []; } }
    const byT = new Map(U.map((c) => [c.ticker, c]));
    const MAX = 30;
    let picked = [];
    const resolve = (txt) => { const out = [];
      String(txt).split(/[,\n]/).map((x) => x.trim()).filter(Boolean).forEach((x) => {
        const c = byT.get(x.padStart(6, '0')) || U.find((u) => u.name === x) || U.find((u) => u.name.includes(x));
        if (c && !out.includes(c.ticker)) out.push(c.ticker); });
      return out; };
    picked = resolve(ta.value).slice(0, MAX);
    ta.style.display = 'none';
    const lab = d.querySelector('label[for="bt-cos"]'); if (lab) lab.textContent = '🏢 비교할 회사 (최대 30곳)';
    const wrap = d.createElement('div'); wrap.className = 'xbt';
    wrap.innerHTML = `<div class="xbt-box"><span id="xbtChips"></span><input class="xbt-in" id="xbtIn" placeholder="회사 이름이나 종목코드를 치고 Enter (예: 현대차, 000660)" autocomplete="off"><ul class="xbt-sug" id="xbtSug" hidden></ul></div>
      <div class="xbt-quick"><b>빠르게 넣기</b><button data-q="watch">⭐ 내 관심회사</button><button data-q="recent">🕘 최근 본 회사</button><button data-q="same">🏭 지금 회사와 같은 업종</button>
        <select id="xbtSec"><option value="">📂 업종 골라 넣기</option>${[...new Set(U.map((c) => c.krx_sector).filter(Boolean))].sort().map((x) => `<option>${esc(x)}</option>`).join('')}</select>
        <button data-q="clear">모두 지우기</button><span class="xbt-cnt" id="xbtCnt"></span></div>`;
    ta.after(wrap);
    const note = ta.parentElement.querySelector('p.muted'); if (note) note.textContent = '꼬리표의 ✕로 빼요. 기준 날짜는 「질문하기」에서 바꿔요.';
    const $q = (x) => wrap.querySelector(x);
    const sync = () => {
      ta.value = picked.join(', ');
      $q('#xbtChips').innerHTML = picked.map((t) => { const c = byT.get(t) || { name: t }; return `<span class="xbt-chip">${esc(c.name)} <small>${esc(t)}</small><button data-x="${esc(t)}" aria-label="${esc(c.name)} 빼기">✕</button></span>`; }).join(' ');
      $q('#xbtCnt').textContent = `${picked.length} / ${MAX}곳`;
      $q('#xbtChips').querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => { picked = picked.filter((x) => x !== b.dataset.x); sync(); }));
    };
    const add = (ts) => { let over = false; ts.forEach((t) => { if (!picked.includes(t)) { if (picked.length < MAX) picked.push(t); else over = true; } }); sync(); if (over) alert('최대 30곳까지 넣을 수 있어요.'); };
    const inp = $q('#xbtIn'), sug = $q('#xbtSug'); let hits = [], on = 0;
    const drawSug = () => { const v = inp.value.trim(); if (!v) { sug.hidden = true; return; }
      hits = U.filter((c) => c.ticker.startsWith(v) || c.name.includes(v)).slice(0, 8); on = 0;
      sug.innerHTML = hits.map((c, i) => `<li data-i="${i}" class="${i ? '' : 'on'}">${esc(c.name)} <small>${esc(c.ticker)} · ${esc(c.krx_sector || '')}</small></li>`).join('') || '<li><small>찾는 회사가 없어요</small></li>';
      sug.hidden = false;
      sug.querySelectorAll('[data-i]').forEach((li) => (li.onmousedown = (e) => { e.preventDefault(); add([hits[+li.dataset.i].ticker]); inp.value = ''; sug.hidden = true; inp.focus(); })); };
    inp.oninput = drawSug;
    inp.onkeydown = (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!hits.length) return; on = (on + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; sug.querySelectorAll('li').forEach((li, i) => li.classList.toggle('on', i === on)); }
      else if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); if (hits[on]) add([hits[on].ticker]); else add(resolve(inp.value)); inp.value = ''; sug.hidden = true; }
      else if (e.key === 'Backspace' && !inp.value && picked.length) { picked.pop(); sync(); } };
    inp.onblur = () => setTimeout(() => (sug.hidden = true), 150);
    inp.onpaste = (e) => { const t = (e.clipboardData || w.clipboardData).getData('text'); if (/[,\n]/.test(t)) { e.preventDefault(); add(resolve(t)); } };
    wrap.querySelectorAll('[data-q]').forEach((b) => (b.onclick = async () => {
      const k = b.dataset.q;
      if (k === 'clear') { picked = []; sync(); return; }
      if (k === 'watch') { let r = []; try { r = (await xapi('/api/watch')).rows || []; } catch (e) { r = []; } if (!r.length) { alert('관심회사가 아직 없어요. 「질문하기」에서 ☆로 추가할 수 있어요.'); return; } add(r.map((x) => x.ticker)); return; }
      if (k === 'recent') { let r = []; try { r = xget('rs:coRecent', []) || []; } catch (e) { r = []; } r = r.map((x) => (typeof x === 'string' ? x : x.ticker)).filter(Boolean); if (!r.length) { alert('최근 본 회사가 아직 없어요.'); return; } add(r); return; }
      if (k === 'same') { const cur = xcur(); const sec = cur && byT.get(cur.ticker) && byT.get(cur.ticker).krx_sector; if (!sec) { alert('지금 고른 회사의 업종 정보가 없어요.'); return; } add(U.filter((c) => c.krx_sector === sec).map((c) => c.ticker)); }
    }));
    $q('#xbtSec').onchange = (e) => { const v = e.target.value; if (v) add(U.filter((c) => c.krx_sector === v).map((c) => c.ticker)); e.target.value = ''; };
    sync();
  }
  // 2안(PM 2026-11-19): 「확인하기」 메뉴를 빼고, 답 화면의 단추로만 검산
  function verifyBtn() {
    const rc = d.getElementById('dl-receipt'); if (!rc || d.getElementById('xVerify')) return;
    const b = d.createElement('button'); b.type = 'button'; b.id = 'xVerify'; b.className = 'btn btn-v';
    b.title = '그때 쓴 자료로 고정해서 앱이 다시 계산해요. 같은 답이 나오면 근거가 있는 계산이에요.';
    b.innerHTML = '🔍 이 답 검산하기';
    b.onclick = () => { w.location.hash = '#/verify'; };
    rc.before(b);
    const p = rc.closest('.rs-tool') && rc.closest('.rs-tool').querySelector('p');
    if (p) p.innerHTML = '<b>검산 · 확인서</b> <span class="muted">같은 자료로 다시 계산해서 같은 답이 나오는지 봐요 · 남에게 받은 확인서 파일도 검산할 수 있어요</span>';
  }
  // 내 기록·알림·검산 화면: 쉬운 이름 + 비어 있을 때 3단계 따라하기 (PM 2026-11-19)
  const guide = (title, sub, steps) => `<div class="xg"><h3>${title}</h3><p>${sub}</p><ol>${steps.map(([b, sm, btn, wait], i) =>
    `<li class="${wait ? 'wait' : ''}"><span class="n">${i + 1}</span><b>${b}</b><small>${sm}</small>${btn ? `<button type="button" data-xg="${i}">${btn}</button>` : ''}</li>`).join('')}</ol></div>`;
  function mineFix() {
    const h2 = d.querySelector('.rs-head h2'); if (!h2) return;
    const t = h2.textContent.trim();
    if (t === '가설 일지') {
      h2.textContent = '내 예상 채점';
      const tiles = d.querySelector('.jn-tiles'); const first = tiles && tiles.querySelector('b');
      if (tiles && first && first.textContent.trim() === '0개') {
        tiles.style.display = 'none';
        const em = [...d.querySelectorAll('.rs-empty')].find((x) => x.textContent.includes('내 예상 적기'));
        const box = d.createElement('div');
        box.innerHTML = guide('아직 적어 둔 예상이 없어요 · 이렇게 시작해요', '실적이 발표되기 <b>전에</b> 내 예상을 적어 두면, 발표 뒤 <b>나와 증권사 중 누가 더 가까웠는지</b> 앱이 자동으로 채점해요.', [
          ['회사 고르기', '「회사 찾아보기 → 질문하기」에서 궁금한 회사를 골라요.', '회사 고르러 가기'],
          ['「증권사들은 실적을 어떻게 보나?」 카드 열기', '답 화면 아래쪽 칸에 <b>내 예상 숫자</b>와 이유를 적어요.', '질문 카드 보러 가기'],
          ['발표되면 자동 채점', '실적 공시가 나오면 여기에 결과가 나와요. 기다리기만 하면 돼요.', '', true]]);
        const g = box.firstElementChild;
        g.querySelectorAll('[data-xg]').forEach((b) => (b.onclick = () => { location.hash = '#/'; scrollTo(0, 0); }));
        if (em) em.replaceWith(g); else tiles.after(g);
      }
    } else if (t === '관심회사 공시함') {
      h2.textContent = '관심회사 새 소식';
      const p = h2.nextElementSibling; if (p) p.innerHTML = '☆ 담아 둔 회사에 <b>새 공시</b>가 나오거나 <b>주가가 크게 움직인 날</b>이 있으면 여기에 모아 보여 드려요.';
    } else if (t.startsWith('이 답, 지금 다시 계산해도')) {
      const lb = d.querySelector('.vf-pic li b'); if (lb && lb.textContent === '그때 받은 답') lb.textContent = '내가 전에 질문해서 받은 결과';
      const p = h2.nextElementSibling; if (p && !p.dataset.x) { p.dataset.x = '1'; p.insertAdjacentHTML('afterbegin', '<b>내가 전에 「질문하기」에서 받은 결과</b>(예: 11월 17일 · 삼성물산 · 증권사 실적 전망)를 <b>그때 자료 그대로</b> 다시 계산해 봐요. '); }
      const h3 = d.querySelector('.vf-recent h3'); if (h3 && h3.textContent === '내가 최근에 본 답') h3.textContent = '내가 전에 질문해서 받은 결과 (최근 5개)';
    }
    // 관심회사가 비었을 때 따라하기 (목록을 다 불러온 뒤에만)
    const wl = d.getElementById('wList');
    if (wl && d.querySelector('.xg-w') && wl.querySelector('[data-x]')) d.querySelector('.xg-w').remove();   // 회사를 담으면 안내를 거둠
    if (wl && !d.querySelector('.xg-w') && !wl.textContent.includes('불러오는 중') && wl.textContent.includes('아직 담은 회사가 없어요')) {
      const box = d.createElement('div');
      box.innerHTML = guide('아직 담은 회사가 없어요 · 이렇게 시작해요', '회사를 담아 두면 앱이 대신 지켜보다가 새 소식을 모아 줘요.', [
        ['회사 담기', '이 화면 아래 「회사 담기」에서 <b>담기</b>를 누르거나, 질문하기 화면에서 <b>☆</b>를 눌러요.', '회사 담기로 내려가기'],
        ['앱이 자동으로 확인', '새 공시와 주가가 크게 움직인 날을 앱이 알아서 살펴봐요.', '', true],
        ['여기서 확인', '「새로 나온 공시」 칸에 모여요. 사고팔라는 뜻은 아니에요.', '', true]]);
      const g = box.firstElementChild; g.classList.add('xg-w');
      g.querySelector('[data-xg]').onclick = () => { const pk = d.getElementById('wPick'); if (pk) pk.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      const hd = d.querySelector('.rs-head'); if (hd) hd.after(g);
    }
  }
  const fix2 = () => { fix(); drawWatch(false); batchFix(); verifyBtn(); mineFix(); };
  fix2();
  new w.MutationObserver(fix2).observe(d.body, { childList: true, subtree: true });
})();
