(() => {
const state = { selected: new Map(), result: null, report: "" };
const API_TIMEOUT_MS = 120000;
let searchSequence = 0;
let resultPage = 0, lastSearchKey = "";

const comparisonRoot = document.getElementById("comparison-pane") || document;
// Guided screens place progress and errors next to the active question.
const $ = (selector) => (document.body.dataset.guided ? document : comparisonRoot).querySelector(selector);
const money = (value) => value == null ? "—" : `${Number(value).toLocaleString("ko-KR")}원`;
const score = (value) => value == null ? "—" : Number(value).toFixed(2);
const node = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

async function api(url, options = {}) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("서버 응답 시간이 120초를 초과했습니다. 서버 상태를 확인한 뒤 다시 시도하세요.");
    }
    throw new Error("로컬 서버에 연결할 수 없습니다. PowerShell에서 .\\scripts\\run.ps1을 실행한 뒤 다시 시도하세요.");
  } finally {
    window.clearTimeout(timeoutId);
  }
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try { const body = await response.json(); detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail); } catch (_) {}
    throw new Error(detail);
  }
  return response.headers.get("content-type")?.includes("json") ? response.json() : response.text();
}

async function loadMetadata() {
  try {
    const ready = await api("/ready");
    $("#data-status").textContent = ready.data_mode === "demo" ? "데모 자료 기반 분석" : "실제 자료 기반 분석";
    $("#demo-banner").hidden = ready.data_mode !== "demo";
    const metadata = await api("/api/v1/industries");
    fillSelect($("#period"), metadata.periods.map((period) => ({ value: period, label: period })));
    $("#period").value = metadata.periods.at(-1) || "";
    await loadIndustries();
  } catch (error) {
    $("#area-district").options[0].textContent="지역 목록을 불러오지 못했습니다. 새로고침해 주세요.";
    showError(`초기화 실패: ${error.message}`);
  }
}

function fillSelect(select, items) {
  select.replaceChildren(...items.map((item) => {
    const option = node("option", "", item.label);
    option.value = item.value;
    return option;
  }));
}

async function loadIndustries() {
  const period = $("#period").value;
  const data = await api(`/api/v1/industries?year_quarter=${encodeURIComponent(period)}`);
  fillSelect($("#industry"), data.items.map((item) => ({ value: item.code, label: `${item.name} (${item.code})` })));
  $("#area-district").value="";
  state.selected.clear(); renderSelected();
  await searchAreas();
}

async function searchAreas() {
  const industry = $("#industry").value;
  const period = $("#period").value;
  if (!industry || !period) return;
  const query = "";
  const sequence = ++searchSequence;
  const region=$("#area-district").value;
  const district=region==="__all__"?"":region;
  const data = await api(`/api/v1/commercial-area-browser?industry_code=${encodeURIComponent(industry)}&year_quarter=${encodeURIComponent(period)}&district=${encodeURIComponent(district)}&explore=${$("#area-explore").checked}&q=${encodeURIComponent(query)}`);
  if (sequence !== searchSequence) return;
  data.items.sort((a,b)=>String(a.commercial_area_name||"" ).localeCompare(String(b.commercial_area_name||""),"ko")||String(a.district_name||a.location?.district_name||"").localeCompare(String(b.district_name||b.location?.district_name||""),"ko")||String(a.commercial_area_id||"").localeCompare(String(b.commercial_area_id||""),"ko"));
  fillSelect($("#area-district"),[{value:"",label:"우선 지역부터 골라주세요"},{value:"__all__",label:"서울 전체"},...data.districts.map(d=>({value:d,label:d}))]);
  $("#area-district").disabled=false;
  $("#area-district").value=region==="__all__"?region:(data.districts.includes(district)?district:"");
  if (!district && region!=="__all__") {
    window.candidateMaps?.search([],addCandidate);
    return;
  }
  window.candidateMaps?.search(data.items,addCandidate);
}

window.comparisonWorkspace={async importCandidates(industry,period,ids){
 if(ids.length<3||ids.length>7)throw new Error("비교할 후보를 3~7곳 선택하세요.");
 const data=await api(`/api/v1/commercial-area-browser?industry_code=${encodeURIComponent(industry)}&year_quarter=${encodeURIComponent(period)}&explore=true`);
 const chosen=ids.map(id=>data.items.find(c=>String(c.commercial_area_id)===String(id)));
 if(chosen.some(c=>!c))throw new Error("일부 후보의 기준 분기 자료를 찾지 못했습니다.");
 $("#period").value=period;await loadIndustries();$("#industry").value=industry;$("#area-district").value="__all__";
 state.selected.clear();chosen.forEach(c=>state.selected.set(String(c.commercial_area_id),{...c,commercial_area_id:String(c.commercial_area_id),deposit:"",monthly_rent:""}));renderSelected();await searchAreas();
 document.getElementById('comparison-tab').click();$("#selected-candidates").scrollIntoView({behavior:'smooth',block:'center'});
}};

function addCandidate(item) {
  const id = String(item.commercial_area_id);
  if (state.selected.size >= 7 || state.selected.has(id)) return;
  state.selected.set(id, { ...item, commercial_area_id: id, deposit: "", monthly_rent: "" });
  renderSelected();
}

function renderSelected() {
  if(document.body.dataset.simple) window.simpleWorkspace?.invalidate();
  window.candidateMaps?.selection([...state.selected.keys()]);
  window.storeExplorer?.update([...state.selected.values()],$("#industry").value);
  const container = $("#selected-candidates"); container.replaceChildren();
  $("#selected-count").textContent = `${state.selected.size} / 7`;
  if (!state.selected.size) { container.append(node("p", "empty", "아직 선택한 상권이 없습니다.")); return; }
  state.selected.forEach((item, id) => {
    const card = node("div", "candidate-card");
    const title = node("div"); title.append(node("h4", "", item.commercial_area_name)); if (!document.body.dataset.simple) title.append(node("p", "", id)); card.append(title);
    const remove = node("button", "remove-button", "제거"); remove.type = "button";
    remove.addEventListener("click", () => { state.selected.delete(id); renderSelected(); }); card.append(remove);
    container.append(card);
  });
}

function showError(message) { const box = $("#form-error"); box.textContent = message; box.hidden = false; }
function clearError() { $("#form-error").hidden = true; }

function setAnalysisPending(isPending) {
  if(document.body.dataset.simple){document.getElementById("growth-pane").inert=isPending;$("#comparison-form").inert=isPending;}
  $("#progress-panel").hidden = !isPending;
  $("#comparison-form").setAttribute("aria-busy", String(isPending));
  $("#submit-button").disabled = isPending;
}

function requestPayload() {
  const candidates = [...state.selected.values()].map((item) => {
    const hasRent = item.deposit !== "" || item.monthly_rent !== "";
    return {
      commercial_area_id: item.commercial_area_id,
      deposit: hasRent ? Number(item.deposit) : null,
      monthly_rent: hasRent ? Number(item.monthly_rent) : null,
    };
  });
  return {
    industry_code: $("#industry").value,
    year_quarter: $("#period").value,
    exclude_cost: true,
    candidates,
    comparison_mode: $("#custom-comparison").checked ? "custom" : "automatic",
    weights: !$("#custom-comparison").checked ? {demand: 34, competition: 33, stability: 33, affordability: 0} : {
      demand: Number($("#weight-demand").value), competition: Number($("#weight-competition").value),
      stability: Number($("#weight-stability").value), affordability: 0,
    },
    user_note: $("#user-note").value.trim() || null,
  };
}

async function submitComparison(event) {
  event.preventDefault(); clearError();
  if (state.selected.size < 3 || state.selected.size > 7) { showError("후보 상권을 세 곳 이상 일곱 곳 이하로 선택하세요."); return; }
  const payload = requestPayload();
  if (payload.comparison_mode === "custom" && Math.abs(Object.values(payload.weights).reduce((a, b) => a + b, 0) - 100) > 0.000001) { showError("가중치 합계는 백이어야 합니다."); return; }
  if (payload.candidates.some((candidate) => (candidate.deposit == null) !== (candidate.monthly_rent == null))) { showError("보증금과 월세는 둘 다 입력하거나 둘 다 비워 주세요."); return; }
  setAnalysisPending(true); $("#results-panel").hidden = true;
  try {
    const result = await api(document.body.dataset.simple ? "/api/v1/comparisons/basic" : "/api/v1/comparisons", { method: "POST", body: JSON.stringify(payload) });
    state.result = result;
    state.report = await api(`/api/v1/comparisons/${result.comparison_id}/report`, { headers: {} });
    renderResults(result, state.report);
    if(document.body.dataset.simple) window.simpleWorkspace?.navigate("result");
  } catch (error) { showError(`분석 실패: ${error.message}`); }
  finally { setAnalysisPending(false); }
}

function renderResults(result, report) {
  $("#results-panel").hidden = false;
  window.candidateMaps?.update("comparison",result.candidates); $("#report-status").textContent = result.status;
  $("#demo-banner").hidden = !result.is_demo_data;
  const priority = $("#priority-list"); priority.replaceChildren();
  const available=result.candidates.filter(c=>c.scores.total!=null);
  priority.append(node("li","",`${result.candidates.length}곳 중 ${available.length}곳에 기존 ${result.industry.name} 비교 자료가 있습니다.`));
  $("#ranking-held").hidden = !result.ranking_held;
  const tbody = $("#comparison-body"); tbody.replaceChildren();
  result.candidates.forEach((candidate) => {
    const row = node("tr");
    [candidate.commercial_area_name, money(candidate.metrics.estimated_sales), candidate.metrics.store_count ?? "—", score(candidate.scores.demand), score(candidate.scores.competition), score(candidate.scores.stability), score(candidate.scores.total), `${candidate.data_coverage.toFixed(2)}%`]
      .forEach((value) => row.append(node("td", "", String(value)))); tbody.append(row);
  });
  const context = result.benchmark_context;
  $("#benchmark-summary").textContent = context ? `${context.scope} · ${result.industry.name} · ${context.reference_period} · 전체 ${context.universe_count}곳 / 매출·점포 유효 ${context.eligible_count}곳. 지표별 유효 표본은 상세 표에서 확인하세요. ${result.comparison_mode === "automatic" ? "종합은 세 차원 동일 비중의 참고 요약입니다." : "고급 설정의 개인 선호를 적용했습니다."}` : "이전 계산 버전의 결과입니다. 다시 비교하면 전체 상권 기준이 적용됩니다.";
  const calculation=$("#score-live-calculation");calculation.replaceChildren();
  calculation.append(node("h4", "", "이번 결과의 실제 계산 내역"));
  const labels={demand:"매출 기회",competition:"경쟁 여건",stability:"운영 안정성"};
  result.candidates.forEach(c => {
    if(c.scores.total == null){calculation.append(node("p", "hint", `${c.commercial_area_name}: 자료 부족으로 종합 계산 보류`));return;}
    const terms=Object.entries(labels).filter(([key])=>c.scores[key]!=null && result.weights.effective[key]>0).map(([key,label])=>`${label} ${score(c.scores[key])} × ${(result.weights.effective[key]*100).toFixed(4)}%`);
    calculation.append(node("p", "hint", `${c.commercial_area_name}: ${terms.join(" + ")} = ${score(c.scores.total)}점 (표시 비중 반올림)`));
  });
  renderLocationScores(result);
  $("#candidate-summaries").replaceChildren();
  renderSiteStages(result);
  renderDetails(result.candidates);
  fillList($("#checked-list"), result.field_visit_checklist.data_confirmed);
  fillList($("#field-list"), result.field_visit_checklist.field_required);
  $("#report-preview").textContent = report;
  window.dispatchEvent(new CustomEvent("comparison-report-ready", {detail:{result,report}}));
  $("#review-button").disabled = result.status !== "draft";
  $("#approve-button").disabled = result.status !== "reviewed";
  $("#results-panel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function fillList(container, items) { container.replaceChildren(...items.map((item) => node("li", "", item))); }

function selectReviewCandidate(result,c){
 const section=$("#industry-second");section.open=true;
 const toggle=$("#review-candidate");if(toggle){toggle.value=c.commercial_area_id;toggle.dispatchEvent(new Event('change'));}
 section.scrollIntoView({behavior:'smooth',block:'start'});
}
function renderLocationScores(result){
 const root=$("#location-score-summary");root.replaceChildren();
 root.append(node("h3","","선택한 후보를 한눈에 비교하세요."));
 root.append(node("p","hint","입지 점수는 인구·집객 규모의 참고값입니다. 살펴보기를 누르면 해당 후보의 업종 자료나 유사 상권을 확인합니다."));
 const table=node("table","benchmark-table"),head=node("tr");["선택한 상권","입지 점수 / 100","기존 업종 자료","추가 검토"].forEach(t=>head.append(node("th","",t)));table.append(head);
 [...result.candidates].sort((a,b)=>(b.location_score?.value??-1)-(a.location_score?.value??-1)).forEach(c=>{const row=node("tr"),entry=c.location_score,available=c.scores.total!=null;
 row.append(node("th","",c.commercial_area_name),node("td","",entry?.value!=null?`${entry.value.toFixed(1)}점 · ${entry.rank}위`:"자료 부족 · 보류"),node("td","",available?"있음":"없음"));
 const cell=node("td"),button=node("button","","살펴보기");button.type="button";button.onclick=()=>selectReviewCandidate(result,c);cell.append(node("span","hint",available?"실제 업종 실적 ":`유사 상권 ${c.analogue_review?.peers?.length||0}곳 `),button);row.append(cell);table.append(row);
 });const wrap=node("div","benchmark-scroll");wrap.append(table);root.append(wrap);
 const method=node("details");method.append(node("summary","","입지 점수의 항목별 계산 보기"),node("p","hint","서울 전체 상권의 규모 백분위: 상주인구 30% + 직장인구 20% + 유동인구 30% + 집객시설 20%. 검증된 업종 비중이나 성공확률이 아닙니다. 네 항목이 모두 있어야 합산하며 동점은 같은 순위입니다."));
 result.candidates.forEach(c=>method.append(node("p","hint",`${c.commercial_area_name}: ${(c.location_score?.parts||[]).map(p=>`${p.label} ${p.percentile??'미확인'}점 × ${Math.round(p.weight*100)}%`).join(' + ')}`)));root.append(method);
}

function renderCandidateSummaries(result){
 const container=$("#candidate-summaries");container.replaceChildren();
 result.candidates.forEach((c,index)=>{
  const card=node("article","candidate-summary-card");card.append(node("h4","",c.commercial_area_name),node("span","summary-badge",c.ranking_status==="excluded"?"新規 입지 검토".replace("新規","신규"):"업종 자료로 비교 가능"));
  const metrics=c.site_review?.metrics||[],population=metrics.filter(m=>["resident_population","working_population","foot_traffic"].includes(m.key)&&m.percentile!=null).sort((a,b)=>b.percentile-a.percentile);
  card.append(node("p","",population.length?`${population[0].label} 규모: 서울 비교 상권의 ${population[0].percentile>=75?"상위 25% 범위":population[0].percentile>=50?"중앙 수준 이상":"중앙 수준 미만"}`:"인구 특성은 자료 확인이 필요합니다."));

  const peers=c.analogue_review?.peers||[];

  const near=node("p","hint","주변 점포: 아래 조사 기능에서 확인하세요.");card.append(near);
  if(result.industry.name==='PC방'&&c.location?.latitude!=null)api(`/api/v1/nearby-stores?category=${encodeURIComponent('PC방')}&lat=${c.location.latitude}&lng=${c.location.longitude}&radius=500`).then(d=>{near.textContent=`주변 PC방 ${d.count}곳 기록 · 500m · 2026년 6월. 현재 영업 여부 확인 필요`;}).catch(()=>{});
  card.append(node("p","summary-question","방문 시: 고객 흐름·경쟁점 이용률·실제 임대조건을 확인하세요."));
  const button=node("button","","이 후보의 자세한 근거 보기");button.type='button';button.onclick=()=>{const target=document.querySelectorAll('#candidate-details>details')[index];if(target){target.open=true;target.scrollIntoView({behavior:'smooth',block:'start'});}};card.append(button);container.append(card);
 });
}

function renderDetails(candidates) {
  const container = $("#candidate-details"); container.replaceChildren();
  candidates.forEach((candidate) => {
    const card = node("details", "detail-card result-more"); card.append(node("summary", "", candidate.commercial_area_name+" · 상세 근거 보기"));
    if(candidate.site_review && candidate.ranking_status==="excluded"){renderSiteReview(card,candidate);container.append(card);return;}
    card.append(node("p", "hint", `상태: ${candidate.ranking_status} · 데이터 충족도 ${candidate.data_coverage.toFixed(2)}%`));
    renderBenchmarks(card, candidate);
    card.append(node("h4", "", "강점")); const strengths = node("ul"); fillList(strengths, candidate.strengths.length ? candidate.strengths : ["구조화 지표에서 확정한 상대 강점 없음"]); card.append(strengths);
    card.append(node("h4", "", "위험·확인사항")); const risks = node("ul"); fillList(risks, [...candidate.risks, ...candidate.items_to_verify]); card.append(risks);
    const details = node("details"); details.append(node("summary", "", `상세 근거 ${candidate.evidence.length}건`));
    candidate.evidence.forEach((evidence) => details.append(node("div", "evidence-item", `${evidence.metric}: ${evidence.value} ${evidence.unit} · ${evidence.reference_period} · ${evidence.source_name} · ${evidence.evidence_id}`)));
    card.append(details); container.append(card);
  });
}


function renderSiteStages(result){
 const one=$("#site-stage-one"),two=$("#site-stage-two");one.replaceChildren();two.replaceChildren();
 one.append(node("h3","","① 선택한 상권의 입지 여건을 비교해 보세요."),node("p","hint","업종 매출 자료 유무와 관계없이 같은 기준으로 비교합니다. 인구·시설 규모가 크다고 해당 업종에 더 적합한 것은 아닙니다."));
 const table=node("table","benchmark-table"),head=node("tr");head.append(node("th","","입지 지표"));result.candidates.forEach(c=>head.append(node("th","",c.commercial_area_name)));table.append(head);
 const fields=["resident_population","working_population","foot_traffic","facility_count","subway_count","bus_stop_count"];
 fields.forEach(key=>{const row=node("tr"),sample=result.candidates.flatMap(c=>c.site_review?.metrics||[]).find(m=>m.key===key);row.append(node("th","",sample?.label||key));result.candidates.forEach(c=>{const m=c.site_review?.metrics.find(m=>m.key===key);row.append(node("td","",m?benchmarkValue(m.value,m.unit):"資料 없음".replace("資料","자료")));});table.append(row);});
 const wrap=node("div","benchmark-scroll");wrap.append(table);one.append(wrap,node("p","hint",`기준: ${result.reference_period} 보유 서울시 인구·집객시설 자료. 유동인구는 고유 방문자 수가 아닙니다. 주변 경쟁점은 아래 후보별 반경 500m의 2026년 6월 점포 기록에서 별도로 확인합니다.`));
 two.append(node("h3","","관심 있는 후보 하나를 살펴보세요."));
 const label=node("label","","살펴볼 상권 "),select=node("select");select.id="review-candidate";
 result.candidates.forEach(c=>{const option=node("option","",c.commercial_area_name);option.value=c.commercial_area_id;select.append(option);});label.append(select);two.append(label);
 const content=node("div","selected-review");two.append(content);
 function renderCandidate(){
 const c=result.candidates.find(c=>c.commercial_area_id===select.value),review=c.analogue_review;content.replaceChildren();content.append(node("h4","",c.commercial_area_name));
 if(c.scores.total!=null){content.append(node("p","",`기존 ${result.industry.name} 자료가 있습니다. 업종 참고 점수 ${score(c.scores.total)}점.`),node("p","hint",`매출 기회 ${score(c.scores.demand)} · 경쟁 여건 ${score(c.scores.competition)} · 운영 안정성 ${score(c.scores.stability)}`));
 }else{
 const peers=review?.peers||[];content.append(node("p","",peers.length?`기존 업종 자료는 없습니다. 비슷한 상권 ${peers.length}곳의 자료를 참고합니다.`:"비교할 유사 상권 자료가 부족합니다."));
 if(peers.length){
 const peerLabel=node("label","","참고 상권 "),peerSelect=node("select");peers.forEach((peer,i)=>{const option=node("option","",peer.name);option.value=i;peerSelect.append(option);});peerLabel.append(peerSelect);content.append(peerLabel);
 const panel=node("div","peer-comparison");content.append(panel);
 function renderPeer(){const peer=peers[Number(peerSelect.value)];panel.replaceChildren();const differences=peer.differences||[],larger=differences.filter(d=>d.target>d.peer).map(d=>d.label),smaller=differences.filter(d=>d.target<d.peer).map(d=>d.label);
 const reason=node("section","peer-selection-reason");reason.append(node("h4","",`${peer.name}이 참고 상권으로 선정된 이유`));
 const facts=node("div","peer-selection-facts");facts.append(node("span","",`공통 비교 지표 ${peer.shared_count??differences.length}개`),node("span","",`평균 백분위 차이 ${peer.distance==null?'미확인':(peer.distance*100).toFixed(1)+'%p'}`),node("span","",peer.same_type?'같은 상권 유형':'다른 상권 유형'));reason.append(facts);
 reason.append(node("p","hint","같은 업종·같은 분기의 자료에서 공통 지표 3개 이상, 평균 백분위 차이 20%p 이하인 상권을 찾습니다. 같은 상권 유형을 우선하고 그 안에서 차이가 작은 최대 3곳을 표시합니다."));
 const method=node("details");method.append(node("summary","백분위 차이는 무엇인가요?"),node("p","hint","인구·시설·교통 규모가 비교 집단에서 차지하는 상대 위치의 차이입니다. 평균 차이가 작을수록 이 지표들의 규모가 비슷합니다. 실제 값의 차이율이나 지도상 거리가 아니며, 매출로 유사 상권을 선정하지 않습니다."));reason.append(method);panel.append(reason);
 panel.append(node("p","review-takeaway",`${peer.name}보다 ${larger.length?larger.join('·')+' 규모가 큽니다.':'큰 규모 지표는 없습니다.'} ${smaller.length?smaller.join('·')+' 규모는 작습니다.':''}`));
 const table=node("table","benchmark-table"),head=node("tr");["비교 항목","선택 후보","참고 상권","규모 차이"].forEach(t=>head.append(node("th","",t)));table.append(head);
 differences.forEach(d=>{const row=node("tr");const diff=d.target===d.peer?'동일':d.peer>0?`${(d.target/d.peer).toFixed(1)}배`:d.target>d.peer?'선택 후보가 큼':'선택 후보가 작음';[d.label,benchmarkValue(d.target,d.unit),benchmarkValue(d.peer,d.unit),diff].forEach(t=>row.append(node("td","",t)));table.append(row);});const wrap=node("div","benchmark-scroll");wrap.append(table);panel.append(wrap);
 panel.append(node("div","peer-observed",`참고 상권 ${peer.name}의 기존 ${result.industry.name} 실적 · 점포당 분기 추정매출 ${peer.sales_per_store==null?'미확인':'약 '+Math.round(peer.sales_per_store/10000).toLocaleString('ko-KR')+'만원'} · 점포 ${peer.store_count??'미확인'}곳 · 폐업 비율 ${peer.closing_rate==null?'미확인':peer.closing_rate.toFixed(1)+'%'}`),node("p","hint","규모 차이는 창업 유불리 판정이 아닙니다. 참고 상권 실적은 선택 후보의 예상 매출이 아닙니다."));
 }peerSelect.onchange=renderPeer;renderPeer();
 }
 }
 const criteria=node("details");criteria.append(node("summary","","비교 기준·전체 근거 보기"),node("p","hint",review?.method||"같은 업종·분기의 실제 자료를 사용합니다."));const button=node("button","","이 후보의 전체 수치 보기");button.type='button';button.onclick=()=>{const index=result.candidates.indexOf(c),target=$("#candidate-details").children[index];if(target){target.open=true;target.scrollIntoView({behavior:'smooth'});}};criteria.append(button);content.append(criteria,node("p","summary-question","현장 확인: 고객층·경쟁점 이용률·임대조건을 살펴보세요."));
 }select.onchange=renderCandidate;renderCandidate();

}

function renderSiteReview(card,candidate){
 const review=candidate.site_review,loc=candidate.location||{};
 card.append(node("p","profile-labels","신규 입지 검토 · 업종 점수 산출 안 함"),node("p","hint",`${loc.district_name||"지역 미확인"} · 상권 변화: ${loc.change_label||"미확인"} · ${review.period}`));
 card.append(node("p","", "해당 업종의 매출·점포 자료는 없습니다. 아래 지역 특성과 주변 점포를 근거로 방문할 가치를 검토해 보세요."));
 const table=node("table","benchmark-table"),head=node("tr");["지역 특성","보유자료 값","서울 상권 중앙값","규모 백분위"].forEach(t=>head.append(node("th","",t)));table.append(head);
 review.metrics.forEach(m=>{const row=node("tr");[m.label,benchmarkValue(m.value,m.unit),benchmarkValue(m.median,m.unit),m.percentile==null?"자료 없음":`${m.percentile} / 100 · ${m.sample_size}곳 기준`].forEach(t=>row.append(node("td","",t)));table.append(row);});
 const wrap=node("div","benchmark-scroll");wrap.append(table);card.append(wrap,node("p","hint",`${review.source} · ${review.scope}. ${review.note}`));
 const present=review.metrics.filter(m=>m.percentile!=null&&m.percentile>=75).map(m=>m.label);
 card.append(node("h4","","자료로 확인할 수 있는 점"),node("p","",present.length?`${present.join("·")} 규모가 비교 대상의 상위 25% 범위입니다. 실제 고객층과 이용 목적을 현장에서 확인하세요.`:"인구·시설 규모만으로 뚜렷한 기회를 확정하기 어렵습니다. 고객층과 시간대별 동선을 확인하세요."));
 const nearby=node("p","hint","주변 점포 기록 확인 중…");card.append(node("h4","","대표 위치 주변 경쟁점 · 반경 500m"),nearby);
 if(state.result.industry.name==='PC방'&&loc.latitude!=null&&loc.longitude!=null){api(`/api/v1/nearby-stores?category=${encodeURIComponent('PC방')}&lat=${loc.latitude}&lng=${loc.longitude}&radius=500`).then(data=>{nearby.textContent=`${data.period} 보유자료에서 PC방 ${data.count}곳 확인. `+(data.count?`가장 가까운 기록: ${data.items[0].name} · 직선거리 ${data.items[0].distance_m}m. `:"")+"현재 영업 여부는 미확인이며, 0곳은 실제 PC방 부재를 뜻하지 않습니다.";}).catch(()=>{nearby.textContent="주변 점포 기록을 불러오지 못했습니다. 위의 주변 점포 조사에서 다시 확인하세요.";});}else{nearby.textContent="위의 주변 점포 조사에서 점포자료 업종을 선택해 확인하세요. 업종 분류가 달라 자동으로 대응하지 않습니다.";}
 card.append(node("h4","","방문해서 확인할 질문"));const questions=node("ul");fillList(questions,["평일·주말, 오후·저녁에 실제로 어떤 고객층이 이동하나요?","주변 경쟁점은 영업 중인가요? 가격·좌석·시설과 이용률은 어떤가요?","공실의 가시성·접근성과 임대조건, 시설 투자비는 감당할 수 있나요?"]);card.append(questions,node("p","notice","현장방문 검토 자료입니다. 창업 추천이나 예상 수익·매출 예측이 아닙니다."));
}

function benchmarkValue(value, unit) {
  if (value == null) return "미확인";
  return `${Number(value).toLocaleString("ko-KR", {maximumFractionDigits: 2})} ${unit}`;
}
function renderBenchmarks(card, candidate) {
  const profile = candidate.profile;
  if (!profile) return;
  card.append(node("p", "profile-labels", profile.labels.join(" · ") || "뚜렷한 강점 판정 없음"));
  profile.notes.forEach(note => card.append(node("p", "hint", note)));
  const location = candidate.location || {};
  card.append(node("p", "hint", `입지: ${location.district_name || "자치구 미확인"} · 상권 변화: ${location.change_label || "미확인"}`));
  const wrap = node("div", "benchmark-scroll"); const table = node("table", "benchmark-table");
  const header = node("tr"); ["지표", "실제 값", "전체 중앙값", "유리한 방향 백분위", "유효 상권"].forEach(label => header.append(node("th", "", label))); table.append(header);
  (candidate.benchmarks || []).forEach(b => {
    const row=node("tr");
    [b.label, benchmarkValue(b.value,b.unit), benchmarkValue(b.median,b.unit), b.percentile == null ? "미확인" : `${score(b.percentile)} / 100`, `${b.sample_size}곳`].forEach(text => row.append(node("td", "", text)));
    table.append(row);
    const formula=node("tr");const cell=node("td", "benchmark-formula", `계산: ${b.formula} · ${b.higher_is_better ? "값이 클수록" : "값이 작을수록"} 유리한 방향 백분위가 높음. 입지·추세 지표는 참고용. 근거: ${Object.values(b.evidence_ids).join(" / ") || "자료 없음"}`);cell.colSpan=5;
    (b.sources || []).forEach(source => { cell.append(document.createTextNode(" · 출처: ")); if(source.url) { const link=node("a", "", source.name);link.href=source.url;link.target="_blank";link.rel="noopener noreferrer";cell.append(link); } else cell.append(document.createTextNode(source.name)); });
    formula.append(cell);table.append(formula);
  });wrap.append(table);
  const highlights=node("div", "benchmark-highlights");
  ["sales_per_store", "store_count", "closing_rate"].forEach(key => { const b=(candidate.benchmarks || []).find(item => item.key===key); if(b) highlights.append(node("p", "hint", `${b.label}: ${benchmarkValue(b.value,b.unit)} · 전체 중앙값 ${benchmarkValue(b.median,b.unit)} · 유리한 방향 백분위 ${score(b.percentile)} / 100 · 유효 ${b.sample_size}곳`)); });
  card.append(highlights);
  const full=node("details", "benchmark-details");full.append(node("summary", "", `지표 ${candidate.benchmarks?.length || 0}개 · 실제 값과 전체 비교 기준 보기`),wrap);card.append(full);
  const rules=node("details");rules.append(node("summary", "", "자동 판정 기준과 출처"),node("p", "hint",profile.criteria));
  rules.append(node("p", "hint", "출처: 서울시 공개자료와 팀 보유 가공자료. 각 지표는 선택 분기 자료만 사용합니다. 원천 공개일은 미확인이며 미래 예측이 아닌 사후 관측 비교입니다."));card.append(rules);
}

async function transition(target) {
  if (!state.result) return;
  try {
    const result = await api(`/api/v1/comparisons/${state.result.comparison_id}/${target}`, { method: "POST", body: JSON.stringify({ actor: "local-user" }) });
    state.result = result; renderResults(result, state.report);
  } catch (error) { showError(`상태 변경 실패: ${error.message}`); }
}

document.addEventListener("DOMContentLoaded", () => {
  loadMetadata();
  const toggleWeights = () => { const custom = $("#custom-comparison").checked; $("#advanced-comparison").open = custom; comparisonRoot.querySelectorAll(".weights input").forEach(input => { input.disabled = !custom; }); };
  toggleWeights();
  $("#custom-comparison").addEventListener("change", toggleWeights);
  $("#period").addEventListener("change", loadIndustries);
  function syncSearchControls(){
    const all=$("#area-district").value==="__all__",explore=$("#area-explore").checked;
    $("#purpose-compare").setAttribute("aria-pressed",String(!explore));$("#purpose-explore").setAttribute("aria-pressed",String(explore));
    $("#purpose-help").textContent=explore?"자료 없는 상권은 현장 조사 후보입니다. 점포가 없다는 뜻이 아니며, 해당 업종 점수는 산출하지 않습니다.":"매출 기회·경쟁 여건·운영 안정성을 비교할 후보를 찾습니다.";
    $("#search-condition-summary").textContent=`탐색 범위: ${all?"서울 전체":($("#area-district").value||"자치구 선택 전")} · ${explore?"신규 입지 포함":"업종 자료 있는 후보"}`;
  }
  $("#purpose-compare").onclick=()=>{$("#area-explore").checked=false;syncSearchControls();searchAreas();};
  $("#purpose-explore").onclick=()=>{$("#area-explore").checked=true;syncSearchControls();searchAreas();};
  $("#area-district").addEventListener("change",syncSearchControls);syncSearchControls();
  $("#area-explore").addEventListener("change",searchAreas);
  $("#area-district").addEventListener("change", () => {searchAreas();});
  $("#industry").addEventListener("change", () => { state.selected.clear(); renderSelected(); searchAreas(); });
  $("#comparison-form").addEventListener("submit", submitComparison);
  $("#review-button").addEventListener("click", () => transition("review"));
  $("#approve-button").addEventListener("click", () => transition("approve"));
});

})();
