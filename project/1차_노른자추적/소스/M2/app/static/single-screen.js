(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const targets = {find: $('growth-pane'), compare: $('comparison-form'), result: $('results-panel'), visit: $('visit-heading')};
  function navigate(step, push = true) {
    if (!targets[step]) step = 'find';
    if ((step === 'result' || step === 'visit') && $('results-panel').hidden) step = 'compare';
    if(push && location.hash !== '#' + step) history.pushState(null, '', '#' + step);
    document.querySelectorAll('.simple-steps a').forEach(a => {
      if(a.hash === '#' + step) a.setAttribute('aria-current','step'); else a.removeAttribute('aria-current');
    });
    targets[step].scrollIntoView({behavior: 'smooth', block: 'start'});
  }
  function invalidate() {
    $('results-panel').hidden = true;
    $('simple-summary').textContent = '조건이 바뀌었습니다. 후보를 다시 찾고 비교하세요.';
  }
  window.simpleWorkspace = {
    navigate, invalidate,
    initialized() {
      $('growth-pane').querySelector('.mode-intro h2').textContent = '01 · 조건 설정과 후보 찾기';
      $('growth-pane').querySelector('.mode-intro p').textContent = '지역·업종·분기를 정해 방문할 후보를 찾으세요.';
      $('growth-model-summary').textContent = '먼저 지역 특성으로 찾고, 후보는 입지 여건 참고 점수순으로 보여드립니다.';
      $('growth-empty').textContent = '조건을 정하고 후보 찾기를 누르세요.';
      $('growth-status').textContent = '업종 자료 없는 상권도 포함하는 입지 탐색으로 시작합니다.';
    },
    candidatesReady() {
      $('simple-summary').textContent = '후보를 찾았습니다. 기본 5곳 선택 · 최대 7곳까지 조정한 뒤 비교하세요.';
      $('results-panel').hidden = true;
      const labels=['growth-region','growth-industry','growth-period'].map(id=>$(id).selectedOptions[0]?.textContent||'');
      $('growth-condition').querySelector(':scope > summary').textContent=labels.join(' · ')+' · 조건 수정';
      $('growth-condition').open = false;
    }
  };
  // Existing modules retain their own controls and data; these hooks only arrange the screen.
  const growthForm = $('growth-growth-form');
  const conditions = document.createElement('details');conditions.id='growth-condition';conditions.open=true;
  const heading=document.createElement('summary');heading.textContent='지역·업종·탐색 조건';conditions.append(heading);
  growthForm.before(conditions);conditions.append(growthForm);
  const direct = $('direct-picker');
  const comparisonPanel = $('comparison-form').closest('.panel');
  comparisonPanel.id='simple-comparison-input';
  const more=document.createElement('details');more.className='simple-more';
  const summary=document.createElement('summary');summary.textContent='주변 점포와 반경 확인';more.append(summary);
  const mapSettings=[...document.querySelectorAll('body > details')].find(d=>d.querySelector('#naver-id'));
  const mapSection = document.querySelector('.candidate-map-growth');
  const mapLayout = document.createElement('div');mapLayout.className='simple-map-layout';
  mapSection.before(mapLayout);mapLayout.append(mapSection,$('growth-candidates'));
  if(mapSettings){
    mapSettings.id='simple-map-settings';mapSettings.classList.add('simple-map-settings');
    mapSettings.querySelector('summary').textContent='지도 연결 설정';
    mapSection.querySelector('h3').textContent='후보 위치를 지도에서 확인하세요';
    mapSection.querySelector('h3').after(mapSettings);
    const setupHelp=mapSettings.querySelectorAll(':scope > p');
    setupHelp[setupHelp.length-1].textContent='네이버 클라우드에서 Dynamic Map을 활성화하고 아래 접속 주소를 Web 서비스 URL로 등록하세요. Client ID만 입력합니다. 지도 요청에는 사용량 요금이 적용될 수 있습니다.';
    const origin=document.createElement('p');origin.className='simple-map-origin';origin.textContent='등록할 접속 주소: '+location.origin;mapSettings.append(origin);
    $('naver-id').placeholder='네이버 지도 Client ID';
    const extra=document.createElement('details');extra.className='simple-map-storage';
    const title=document.createElement('summary');title.textContent='지도 ID 보관 옵션';extra.append(title);
    extra.append($('naver-save'),$('naver-load'),$('naver-clear'));mapSettings.append(extra);
  }
  const mapList=mapSection.querySelector('.map-candidate-list');
  const links=document.createElement('details');links.className='simple-map-links';
  const linksTitle=document.createElement('summary');linksTitle.textContent='후보별 네이버지도 검색';links.append(linksTitle);
  mapList.before(links);links.append(mapList);
  for(const canvas of document.querySelectorAll('.candidate-map-canvas')){
    const hint=document.createElement('div');hint.className='simple-map-placeholder';
    const title=document.createElement('strong');title.textContent='지도를 연결해 위치를 확인하세요';
    const text=document.createElement('p');text.textContent='지도 연결 전에도 후보 선택과 비교, 상권명 검색을 이용할 수 있습니다.';
    const connect=document.createElement('button');connect.type='button';connect.textContent='지도 연결 설정 열기';
    connect.onclick=()=>{mapSettings.open=true;mapSettings.scrollIntoView({behavior:'smooth',block:'center'});$('naver-id').focus({preventScroll:true});};
    hint.append(title,text,connect);canvas.append(hint);
  }
  window.simpleMapActions={
    focusCandidate(id){window.candidateMaps?.focus('growth',id);mapSection.scrollIntoView({behavior:'smooth',block:'start'});},
    openStores(){more.open=true;$('store-workspace').open=true;more.scrollIntoView({behavior:'smooth',block:'start'});}
  };
  const download=document.createElement('button');download.type='button';download.textContent='보고서 내려받기';download.className='button button--secondary';
  download.onclick=()=>{const blob=new Blob([$('report-preview').textContent],{type:'text/plain;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='상권_비교_보고서.md';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  $('report-preview').before(download);
  const stores=$('store-workspace');if(stores)more.append(stores);
  comparisonPanel.append(more);
  more.id='simple-nearby';more.open=true;
  const storesIntro=document.createElement('p');storesIntro.className='hint';storesIntro.textContent='비교 후보를 고른 뒤 업종과 반경을 정해 주변 점포를 확인하세요. 점포 수는 보유자료 기준입니다.';summary.after(storesIntro);
  const visitButton=document.createElement('button');visitButton.type='button';visitButton.className='button button--secondary';visitButton.textContent='지도와 주변 점포 확인';visitButton.onclick=()=>window.simpleMapActions.openStores();$('visit-heading').after(visitButton);
  document.querySelector('.simple-steps').addEventListener('click', e=>{
    const a=e.target.closest('a');if(a){e.preventDefault();navigate(a.hash.slice(1));}
  });
  $('comparison-tab').onclick=()=>{direct.open=false;navigate('compare');};
  $('growth-tab').onclick=()=>navigate('find');
  $('comparison-pane').querySelector('.mode-intro').hidden=true;
  $('comparison-pane').firstElementChild.hidden=true;
  $('growth-report-area').hidden=true;
  $('growth-report-area').classList.add('simple-unused');
  $('report-status').hidden=true;
  $('approve-button').textContent='검토 확정';
  $('comparison-form').addEventListener('change',invalidate);
  // Hide previous comparison when candidate checkboxes change.
  $('growth-candidates').addEventListener('change',invalidate);
  $('growth-pane').querySelectorAll('input,select').forEach(el=>el.addEventListener('change',()=>{conditions.open=true;}));
  window.addEventListener('comparison-report-ready', event=>{
    const r=event.detail.result;
    $('simple-summary').textContent=`${r.industry.name} · ${r.candidates.length}곳 비교 완료 · 입지 차이를 먼저 보고 업종 자료를 추가로 확인하세요.`;
  });
  window.addEventListener('popstate',()=>navigate(location.hash.slice(1),false));
  window.addEventListener('hashchange',()=>navigate(location.hash.slice(1),false));
  const old=location.hash.slice(1);
  const step=old==='comparison'?'compare':old==='growth'?'find':Object.hasOwn(targets,old)?old:'find';
  history.replaceState(null,'','#'+step);
  requestAnimationFrame(()=>navigate(step,false));
})();
