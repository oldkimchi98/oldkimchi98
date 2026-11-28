/* Field notes are stored on this browser only; observed scores remain unchanged. */
window.fieldVisits = (() => {
  const key='commercial-field-visits-v1';
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  let records={};let storageError=false;
  try{records=JSON.parse(localStorage.getItem(key)||'{}');if(!records||Array.isArray(records)||typeof records!=='object')records={};}catch{storageError=true;}
  const id=c=>`${c.industry.code}:${c.commercial_area_id}`;
  function comparison(){
    for(const root of document.querySelectorAll('.field-visit-comparison')){
      root.replaceChildren(el('h3','방문 전후 후보 비교'));
      root.append(el('p','현장 기록은 이 브라우저에만 저장됩니다. 사전 점수에 합산하지 않습니다. 다른 PC로 옮기려면 기록 파일을 내려받으세요.'));
      if(storageError)root.append(el('p','브라우저 저장을 사용할 수 없습니다. 새로고침 전에 기록 파일을 내려받으세요.'));
      const entries=Object.values(records);
      if(!entries.length){root.append(el('p','후보 카드에서 방문 계획과 현장 기록을 저장하면 여기에 나타납니다.'));continue;}
      const table=el('table'),header=el('tr');for(const label of ['상권 / 업종','방문 당시 사전점수','방문일 / 시간','판단','현장 관찰 / 실제 비용'])header.append(el('th',label));table.append(header);
      for(const r of entries){const row=el('tr');for(const v of [r.name+' / '+r.industry,r.score??'미확인',(r.date||'미정')+' '+(r.time||''),r.decision||'방문 예정',`${r.notes||'미기록'} / 보증금 ${r.deposit||'미확인'}, 월세 ${r.rent||'미확인'}원`])row.append(el('td',String(v)));table.append(row);}
      const wrap=el('div');wrap.className='table-wrap';wrap.append(table);root.append(wrap);
      const exportButton=el('button','현장 기록 내려받기 (JSON)');exportButton.type='button';exportButton.onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,records},null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download='상권_현장방문_기록.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};root.append(exportButton);
    }
  }
  function card(c){
    const section=el('section');section.className='visit-lens';section.append(el('h4','방문 전 확인할 이유와 질문'));
    for(const [name,key,question] of [['매출 기회','demand','실제로 고객이 구매하는 업종인가요? 보행량과 구매 고객을 구분해 관찰하세요.'],['경쟁 여건','competition','경쟁점이 적은 이유가 기회인가요, 수요 부족인가요? 경쟁점의 상품·가격·고객층을 확인하세요.'],['운영 안정성','stability','장기 운영 점포와 공실을 확인하세요. 최근 개폐업이나 시설 변화가 있었나요?']]){
      const score=c.scores[key];section.append(el('p',`${name} ${score==null?'미확인':score+'점'} — ${question}`));
    }
    section.append(el('p','방문 우선순위는 현재 지표의 조사 순서이며 창업 성공확률이 아닙니다. 임대비용·예산 적합성은 사전 평가에 포함되지 않습니다.'));
    const map=el('a','지도에서 상권 검색');map.href='https://map.naver.com/p/search/'+encodeURIComponent(c.district_name+' '+c.commercial_area_name);map.target='_blank';map.rel='noopener noreferrer';section.append(map);const neighborhood=(c.commercial_area_name.match(/[가-힣]+(?:동|읍|면)(?=지점|점|\s|$)/)||[])[0];if(neighborhood){const nearby=el('a','동네로 검색');nearby.href='https://map.naver.com/p/search/'+encodeURIComponent(c.district_name+' '+neighborhood);nearby.target='_blank';nearby.rel='noopener noreferrer';section.append(document.createTextNode(' · '),nearby);}section.append(el('p','상권명은 네이버 등록 업체명과 다를 수 있습니다. 검색 결과가 없으면 동네 검색 또는 연결된 지도의 대표 좌표를 확인하세요. 개별 매물 위치는 현장에서 확인하세요.'));
    section.append(el('h4','방문 시간과 관찰 계획'));
    section.append(el('p','현재 선별 점수는 분기 집계 기준입니다. 시간대별 최적 방문시간은 산출하지 않습니다. 평일·주말과 점심·저녁 등 서로 다른 시간에 고객 흐름을 확인하고 관찰 시간을 기록하세요.'));
    const details=el('details');details.append(el('summary','방문을 계획하고, 현장에서 확인한 내용을 기록해 두세요.'));
    const saved=records[id(c)]||{};const fields={};
    function input(name,label,type='text'){const l=el('label',label),n=el(type==='textarea'?'textarea':'input');if(type!=='textarea')n.type=type;n.value=saved[name]||'';if(type==='number')n.min='0';if(type==='textarea')n.maxLength=4000;n.dataset.visitField=name;l.append(n);details.append(l);fields[name]=n;}
    input('date','방문 예정일 / 실제 방문일','date');input('time','관찰 시간대 (예: 평일 12~13시)');
    for(const [name,label] of [['flow','고객 흐름·구매 고객 확인'],['rivals','경쟁점의 가격·상품·고객층 확인'],['vacancy','공실·장기 운영 점포 확인'],['access','접근성·가시성·주변 시설 확인']]){const labelNode=el('label'),box=el('input');box.type='checkbox';box.checked=Boolean(saved[name]);labelNode.append(box,document.createTextNode(label));details.append(labelNode);fields[name]=box;}
    input('deposit','확인한 보증금 (원, 선택)','number');input('rent','확인한 월세 (원, 선택)','number');input('notes','관찰 내용·매물 출처·관리비·권리금·시설비 등','textarea');
    const label=el('label','방문 후 판단'),select=el('select');for(const v of ['방문 예정','재방문','매물 검토','보류']){const opt=el('option',v);opt.value=v;select.append(opt);}select.value=saved.decision||'방문 예정';label.append(select);details.append(label);fields.decision=select;
    const status=el('p');status.setAttribute('role','status');const save=el('button','계획 / 현장 기록 저장');save.type='button';save.onclick=()=>{const r={name:c.commercial_area_name,industry:c.industry.name,area_id:c.commercial_area_id,industry_code:c.industry.code,period:c.latest_observed_period,score:c.scores.total,updated_at:new Date().toISOString()};for(const [name,n] of Object.entries(fields))r[name]=n.type==='checkbox'?n.checked:n.value;records[id(c)]=r;try{localStorage.setItem(key,JSON.stringify(records));status.textContent='이 브라우저에 저장했습니다. 방문 전후 비교에서 확인하세요.';}catch{storageError=true;status.textContent='브라우저 저장 실패: 기록 내려받기로 보관하세요.';}comparison();};
    const remove=el('button','이 후보 기록 삭제');remove.type='button';remove.onclick=()=>{delete records[id(c)];try{localStorage.setItem(key,JSON.stringify(records));}catch{storageError=true;}status.textContent='기록을 삭제했습니다.';comparison();};details.append(save,remove,status);section.append(details);return section;
  }
  document.addEventListener('DOMContentLoaded',comparison);
  return {card,comparison};
})();
