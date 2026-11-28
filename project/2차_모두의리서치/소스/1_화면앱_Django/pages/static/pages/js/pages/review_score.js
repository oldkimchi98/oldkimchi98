// v0.39.33 보고서 평가 — 「증권사 전망 채점」 쉽게 (엔진 /api/broker/scorecard, 연구용 · 외부 공유 0건)
// 한눈에(숫자 3개) → ② 증권사: 「동료보다 실제에 가까웠던 비율」 막대 → ① 회사: 잘 맞는 회사 / 자주 빗나간 회사 TOP 10. 표는 접힘
(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (v, sign) => (v === null || v === undefined ? '—' : (sign && v > 0 ? '+' : '') + Number(v).toFixed(1) + '%');
  const qOrd = (p) => (p ? Number(p.slice(0, 4)) * 10 + Number(p.slice(-1)) : 0);
  const qKo = (p) => (p ? `${p.slice(0, 4)}년 ${p.slice(-1)}분기` : '');
  const COLLECT_FROM = '2025-08-31';
  let tab = 'br';
  let last = null;

  function statusHtml(r) {
    const s = r.status, rep = s.reports, qf = s.quarter_forecasts, ac = s.actuals;
    const collected = rep.from && rep.from <= COLLECT_FROM;
    const latest = ac.latest_mode || ac.latest_005930;
    const per = s.target_periods.map((p) => { const has = latest && qOrd(p) <= qOrd(latest); const n = (qf.by_period || {})[p] || 0;
      return `<span class="pq ${has ? 'has' : ''}">${esc(qKo(p))}<small>${has ? '실적 나옴 ✓' : '실적 기다림'} · 전망 ${n.toLocaleString()}개</small></span>`; }).join('');
    const ready = s.stage === 'scored';
    let next = '';
    if (s.stage === 'no_forecasts' && !collected) next = '다음 할 일: <code>_tools\\broker_fetch\\증권사전망_1년치준비.bat</code> 실행(약 10시간) → 표본 30건 대조 → <code>분기전망_저장.bat</code>';
    else if (s.stage === 'no_forecasts') next = '다음 할 일: 표본 30건 대조(틀림 2건 이하) 뒤 <code>_tools\\broker_fetch\\분기전망_저장.bat</code> 실행';
    else if (s.stage === 'awaiting_actuals') next = '저장한 전망의 실제 실적이 아직 자료에 없어요. 실적이 공시되면 자동으로 채점돼요.';
    const detail = `<div class="bs-periods">${per}</div>
      <p class="muted" style="font-size:13px;margin-top:8px">증권사 보고서 ${rep.files.toLocaleString()}건(${esc(rep.from)} ~ ${esc(rep.to)}) · 저장된 분기 전망 ${qf.approved.toLocaleString()}개(사람 확인 대기 ${qf.proposed.toLocaleString()}개) · 실제 실적 자료 ${esc(latest || '없음')}까지</p>`;
    if (ready) return `<details class="bs-ready"><summary><span class="ok">✓ 채점 준비 완료</span> 증권사 보고서 ${rep.files.toLocaleString()}건 · 실제 실적 ${esc(qKo(latest))}까지 <em>자세히</em></summary>${detail}</details>`;
    return `<b>채점 준비 중</b>${detail}${next ? `<p class="bs-next">${next}</p>` : ''}`;
  }

  function glance(r) {
    const o = r.overall || {}, n = r.periods_scored.length;
    const span = n ? (n === 1 ? qKo(r.periods_scored[0]) : `${qKo(r.periods_scored[0])} ~ ${qKo(r.periods_scored[n - 1])}`) : '';
    const tend = o.signed_median == null ? '' : o.signed_median < -0.5 ? '실제보다 <b>조금 낮게</b> 보는 편' : o.signed_median > 0.5 ? '실제보다 <b>조금 높게</b> 보는 편' : '높게·낮게 치우치지 않음';
    return `<section class="bs-glance" data-keep-lines>
      <p class="bs-lead"><b>${esc(span)}</b>(${n}개 분기) 동안 증권사들이 실적 발표 전에 낸 <b>${esc(r.metric_label)}</b> 전망 <b>${r.counts.scored.toLocaleString()}개</b>를 실제와 비교했어요.${r.counts.awaiting ? ` <span class="muted">(실적을 기다리는 전망 ${r.counts.awaiting.toLocaleString()}개는 다음에 채점)</span>` : ''}</p>
      <div class="bs-tiles">
        <div><b>${pct(o.abs_err_median)}</b><span>실제와 보통 이만큼 달랐어요<small>(차이의 중간값)</small></span></div>
        <div><b>${pct(o.within10_pct)}</b><span>실제와 10% 안으로 맞힌 전망</span></div>
        <div><b class="sm">${tend || '—'}</b><span>낮게 본 경우 ${pct(o.under_pct)} · 높게 본 경우 ${pct(o.over_pct)}</span></div>
      </div>
      ${r.may_say_accurate ? '' : `<p class="muted" style="font-size:13px">채점한 분기가 ${n}개뿐이라 「정확한 증권사」라고 단정하지 않고 「이 기간 성적」으로만 보여 드려요.</p>`}
    </section>`;
  }

  function brHtml(r) {
    const ranked = r.brokers.filter((b) => b.ranked), rest = r.brokers.filter((b) => !b.ranked);
    if (!ranked.length && !rest.length) return '<p class="muted bs-empty">채점된 증권사가 아직 없어요.</p>';
    const tend = (v) => (v == null ? '' : v < -0.5 ? `실제보다 낮게 보는 편 (${pct(v)})` : v > 0.5 ? `실제보다 높게 보는 편 (${pct(v, true)})` : '치우침 거의 없음');
    const row = (b) => { const w = b.win_rate ?? 0, tot = (b.beat || 0) + (b.lose || 0);
      return `<li><span class="bk-rank">${b.rank ?? '–'}</span><div class="bk-main"><div class="bk-top"><b>${esc(b.broker)}</b><span class="bk-wr ${w >= 50 ? 'up' : 'dn'}">${pct(w)}</span></div>
        <div class="bk-bar"><i style="width:${Math.max(2, Math.min(100, w)).toFixed(1)}%" class="${w >= 50 ? 'up' : 'dn'}"></i><em style="left:50%"></em></div>
        <small>동료보다 가까웠던 횟수 ${b.beat ?? 0} / ${tot}번 · 실제와 보통 ${pct(b.abs_err_median)} 차이 · ${tend(b.bias_median)} · 회사 ${b.companies}곳</small></div></li>`; };
    return `<p class="bs-howto" data-keep-lines><b>어떻게 읽나요?</b> 같은 회사·같은 분기를 함께 예측한 <b>다른 증권사들과 겨뤄서, 실제에 더 가까웠던 비율</b>이에요. 막대가 가운데 선(50%)을 넘으면 동료보다 잘 맞힌 편이에요.</p>
      <ol class="bk-list">${ranked.map(row).join('')}</ol>
      ${rest.length ? `<details class="rs-fold"><summary>채점 건수가 적어 순위에서 뺀 증권사 ${rest.length}곳</summary><ol class="bk-list">${rest.map(row).join('')}</ol></details>` : ''}`;
  }

  function coHtml(r) {
    const ok = r.companies.filter((c) => !c.thin && c.abs_err_median != null);
    if (!ok.length) return '<p class="muted bs-empty">증권사 3곳 이상이 예측한 회사가 아직 없어요.</p>';
    const top = ok.filter((c) => c.periods_n >= 2);   // TOP 10은 2개 분기 이상 채점된 회사만(한 분기는 운이 큼)
    const asc = [...top].sort((a, b) => a.abs_err_median - b.abs_err_median).slice(0, 10);
    const desc = [...top].sort((a, b) => b.abs_err_median - a.abs_err_median).slice(0, 10);
    const mxA = Math.max(...asc.map((c) => c.abs_err_median), 1), mxD = Math.max(...desc.map((c) => c.abs_err_median), 1);
    const li = (c, cls, mx) => `<li><div class="co-top"><b>${esc(c.name)}</b><span>${pct(c.abs_err_median)}</span></div><div class="co-bar"><i class="${cls}" style="width:${Math.max(2, (c.abs_err_median / mx) * 100).toFixed(1)}%"></i></div>
      <small>증권사 ${Math.round(c.brokers_median)}곳 · ${c.periods_n}개 분기${c.dispersion_pct != null ? ` · 증권사끼리 의견 차이 ${pct(c.dispersion_pct)}` : ''}</small></li>`;
    return `<p class="bs-howto" data-keep-lines><b>어떻게 읽나요?</b> 막대 = <b>증권사 예측과 실제의 차이</b>(중간값). 짧을수록 실적이 예측대로 나온 회사, 길수록 예상 밖 실적(서프라이즈)이 잦았던 회사예요. 좋고 나쁨이 아니라 <b>예측하기 쉬운 정도</b>예요.</p>
      <div class="co-cols"><section><h3>예측이 잘 맞는 회사 TOP 10</h3><p class="muted" style="font-size:12px;margin:-4px 0 8px">2개 분기 이상 채점된 회사만 · 막대는 이 목록 안에서 비교</p><ol class="co-list">${asc.map((c) => li(c, 'good', mxA)).join('')}</ol></section>
        <section><h3>실적이 예측과 자주 달랐던 회사 TOP 10</h3><p class="muted" style="font-size:12px;margin:-4px 0 8px">실제 이익이 아주 작은 분기가 있으면 차이(%)가 크게 부풀어요. 숫자 크기보다 「자주 빗나간다」는 신호로 보세요.</p><ol class="co-list">${desc.map((c) => li(c, 'bad', mxD)).join('')}</ol></section></div>
      <details class="rs-fold"><summary>회사 ${r.companies.length}곳 전체 표</summary><table class="bs-tb"><thead><tr><th>회사</th><th>분기 수</th><th>증권사 수</th><th class="num">실제와 차이</th><th class="num">증권사끼리 의견 차이</th><th></th></tr></thead>
        <tbody>${r.companies.map((c) => `<tr class="${c.thin ? 'thin' : ''}"><th scope="row">${esc(c.name)} <small>${esc(c.ticker)}</small></th><td>${c.periods_n}</td><td>${Math.round(c.brokers_median)}</td><td class="num">${pct(c.abs_err_median)}</td><td class="num">${pct(c.dispersion_pct)}</td><td>${c.thin ? '<span class="chip-thin">표본 부족</span>' : ''}</td></tr>`).join('')}</tbody></table></details>`;
  }

  function render(r) {
    last = r;
    $('#bsStatus').innerHTML = statusHtml(r);
    const ps = (r.status.periods_available || []).filter((p) => r.status.target_periods.includes(p));
    const sel = $('#bsPeriod');
    if (sel.options.length !== ps.length + 1) { const cur = sel.value; sel.innerHTML = '<option value="">전체</option>' + ps.map((p) => `<option value="${esc(p)}">${esc(qKo(p))}</option>`).join(''); sel.value = ps.includes(cur) ? cur : ''; }
    const scored = r.counts.scored > 0;
    $('#bsCtl').hidden = !scored;
    const g = scored ? glance(r) : '';
    $('#bsCo').innerHTML = scored ? g + coHtml(r) : '';
    $('#bsBr').innerHTML = scored ? g + brHtml(r) : '';
    $('#bsCo').hidden = tab !== 'co';
    $('#bsBr').hidden = tab !== 'br';
    $('#tabCo').setAttribute('aria-selected', String(tab === 'co'));
    $('#tabBr').setAttribute('aria-selected', String(tab === 'br'));
  }

  async function load() {
    const q = new URLSearchParams({ metric: $('#bsMetric').value, period: $('#bsPeriod').value });
    try {
      const x = await fetch('/api/broker/scorecard?' + q, { credentials: 'same-origin' });
      if (!x.ok) throw new Error(String(x.status));
      render(await x.json());
    } catch (e) {
      $('#bsStatus').innerHTML = `<p class="muted">채점 정보를 불러오지 못했어요(${esc(e.message)}). 엔진이 켜져 있는지 확인해 주세요.</p>`;
    }
  }
  const setTab = (t) => { tab = t; if (last) render(last); };
  $('#tabCo').addEventListener('click', () => setTab('co'));
  $('#tabBr').addEventListener('click', () => setTab('br'));
  $('#bsMetric').addEventListener('change', load);
  $('#bsPeriod').addEventListener('change', load);
  load();
})();
