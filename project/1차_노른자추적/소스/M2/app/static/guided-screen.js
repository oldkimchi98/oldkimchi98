(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const steps = ['region','industry','candidates','result','visit'];
  const titles = ['어느 지역에서 검토하시나요?','어떤 업종을 생각하시나요?','이 후보들을 방문해 볼까요?','후보는 어떤 차이가 있나요?','방문 전에 무엇을 확인할까요?'];
  const hints = ['관심 있는 자치구를 고르세요. 아직 정하지 않았다면 서울 전체로 시작하세요.','생각한 업종을 골라주세요. 업종 자료가 없는 상권도 함께 살펴봅니다.','먼저 5곳을 골랐습니다. 지도와 목록에서 3~7곳으로 조정하고 비교하세요.','입지 차이를 먼저 보고, 기존 업종 자료를 추가로 확인하세요.','고객 흐름·경쟁점·임대조건을 확인하고 보고서를 챙기세요.'];
  let current='region', ready=false;
  const form=$('growth-growth-form'), result=$('results-panel');
  const nav=document.querySelector('.simple-steps');nav.replaceChildren();
  steps.forEach((step,i)=>{const a=document.createElement('a');a.href='#'+step;a.textContent=(i+1)+' '+['지역','업종','후보','비교','방문'][i];nav.append(a);});
  const heading=document.createElement('section');heading.className='guided-heading';heading.innerHTML='<p id="guided-progress"></p><h2 id="guided-question" tabindex="-1"></h2><p id="guided-hint"></p>';
  $('simple-summary').before(heading);
  document.querySelector('.workspace-header p').textContent='질문을 따라 방문할 후보를 고르고, 현장 확인을 준비하세요.';
  const region=document.createElement('section');region.id='guided-region';region.className='guided-answer';
  const industry=document.createElement('section');industry.id='guided-industry';industry.className='guided-answer';
  const pair=$('growth-region').closest('.pair');const regionLabel=$('growth-region').closest('label');form.prepend(region,industry);region.append(regionLabel);
  industry.append($('growth-industry').closest('label'));
  const options=document.createElement('details');options.id='guided-options';options.innerHTML='<summary>기준 분기·후보 기준 바꾸기</summary>';
  const period=$('growth-period').closest('label');options.append(period,form.querySelector('.search-step'),$('growth-new-criterion-label'),pair,$('growth-existing-filters'));
  for(const d of [...form.children].filter(e=>e.tagName==='DETAILS')) options.append(d);
  industry.append(options);
  form.querySelector('[name=candidate_count]').value='10';
  const periodNote=document.createElement('p');periodNote.id='guided-period';industry.prepend(periodNote);
  const regionNext=document.createElement('button');regionNext.type='button';regionNext.textContent='다음 · 업종 고르기';regionNext.onclick=()=>navigate('industry');region.append(regionNext);
  $('growth-run').textContent='지도에서 방문 후보 보기';industry.append($('growth-run'),$('growth-status'));
  const results=$('growth-pane').querySelector('.results');results.id='guided-candidates';
  const visit=$('visit-heading').closest('.result-library');visit.id='guided-visit';
  const nearby=$('simple-nearby');visit.append(nearby);nearby.open=false;
  const comparisonInput=$('simple-comparison-input');comparisonInput.hidden=true;
  const controls=document.createElement('div');controls.className='guided-controls';
  const back=document.createElement('button');back.type='button';back.textContent='이전';back.onclick=()=>navigate(steps[Math.max(0,steps.indexOf(current)-1)]);
  const next=document.createElement('button');next.type='button';next.textContent='다음 · 방문 준비';next.onclick=()=>navigate('visit');
  controls.append(back,next);document.querySelector('.workspace-footer').before(controls);
  // Existing modules own analysis, selection and map state. This layer only controls disclosure.
  function navigate(step,push=true) {
    step=({find:'region',growth:'region',compare:'candidates',comparison:'candidates'})[step]||step;
    if(!steps.includes(step))step='region';
    if(step==='candidates'&&!$('growth-candidates').children.length)step='industry';
    if((step==='result'||step==='visit')&&!ready)step=$('growth-candidates').children.length?'candidates':'region';
    current=step;document.body.dataset.guidedStep=step;
    if(push&&location.hash!=='#'+step)history.pushState(null,'','#'+step);
    if(!push&&location.hash!=='#'+step)history.replaceState(null,'','#'+step);
    $('growth-pane').hidden=!['region','industry','candidates'].includes(step);
    $('comparison-pane').hidden=!['result','visit'].includes(step);
    region.hidden=step!=='region';industry.hidden=step!=='industry';
    $('growth-condition').hidden=step==='candidates';$('growth-condition').open=true;
    results.hidden=step!=='candidates';
    result.hidden=!ready;
    for(const e of [...result.children])e.hidden=step==='visit'?e!==visit:e===visit;
    comparisonInput.hidden=true;
    $('guided-progress').textContent=(steps.indexOf(step)+1)+' / 5 단계';
    $('guided-question').textContent=titles[steps.indexOf(step)];
    $('guided-hint').textContent=hints[steps.indexOf(step)];
    nav.querySelectorAll('a').forEach(a=>{if(a.hash==='#'+step)a.setAttribute('aria-current','step');else a.removeAttribute('aria-current');});
    back.hidden=step==='region';next.hidden=step!=='result';
    $('simple-summary').hidden=true;
    $('guided-period').textContent='분석 기준: '+($('growth-period').value||'자료를 불러오는 중');
    window.scrollTo({top:0,behavior:'instant'});
    if(step==='candidates')window.dispatchEvent(new Event('resize'));
  }
  const original=window.simpleWorkspace;
  window.simpleWorkspace={
    ...original,
    navigate,
    initialized(){original.initialized();navigate(current,false);},
    invalidate(){ready=false;original.invalidate();},
    candidatesReady(){original.candidatesReady();queueMicrotask(()=>{compactCards();navigate('candidates');});}
  };
  function compactCards(){
    document.querySelectorAll('#growth-candidates .candidate').forEach(card=>{
      if(card.dataset.compact)return;card.dataset.compact='true';
      const detail=card.querySelector('details');if(!detail)return;
      const paras=[...card.children].filter(e=>e.tagName==='P');
      // Keep data availability and short reasons; move figures and repeated notices into details.
      paras.forEach(p=>{if(!p.classList.contains('location-score-value')&&!p.textContent.startsWith('주요 근거:')&&p!==paras[0])detail.append(p);});
      const why=card.querySelectorAll(':scope > p');why.forEach(p=>{if(p.textContent.startsWith('주요 근거:'))p.textContent=p.textContent.replace('주요 근거:','살펴볼 이유:');});
    });
  }
  // Override the earlier scroll-only navigation without letting it create duplicate history entries.
  nav.addEventListener('click',e=>{const a=e.target.closest('a');if(a){e.preventDefault();e.stopImmediatePropagation();navigate(a.hash.slice(1));}},true);
  window.addEventListener('comparison-report-ready',()=>{ready=true;navigate('result');});
  window.addEventListener('popstate',()=>navigate(location.hash.slice(1),false));
  window.addEventListener('hashchange',()=>navigate(location.hash.slice(1),false));
  $('growth-period').addEventListener('change',()=>{$('guided-period').textContent='분석 기준: '+$('growth-period').value;});
  const observer=new MutationObserver(()=>{document.querySelector('#growth-selection-guide')?.classList.add('guided-secondary');compactCards();if(current==='visit')navigate('visit',false);});
  observer.observe($('growth-candidates'),{childList:true});
  const visitMapButton=visit.querySelector('header button');
  if(visitMapButton)visitMapButton.onclick=()=>{nearby.open=true;$('store-workspace').open=true;nearby.scrollIntoView({behavior:'smooth'});};
  // Show only the essential field checks first.
  const checks=$('field-list');
  function trimChecks(){
    const items=[...checks.children];if(items.length<=5)return;
    let extra=$('guided-extra-checks');
    if(!extra){extra=document.createElement('details');extra.id='guided-extra-checks';extra.innerHTML='<summary>건물·계약 등 추가 확인사항</summary><ul></ul>';checks.after(extra);}
    extra.querySelector('ul').replaceChildren(...items.slice(5));
  }
  new MutationObserver(trimChecks).observe(checks,{childList:true});
  const report=visit.querySelector('.report-panel');report.open=true;
  const preview=document.createElement('details');preview.innerHTML='<summary>보고서 내용 펼쳐보기</summary>';
  $('report-preview').before(preview);preview.append($('report-preview'));
  $('review-button').hidden=true;$('approve-button').hidden=true;
  document.querySelectorAll('.mode-intro,#growth-demo,.results-heading,#growth-mode,#growth-held,#growth-selection-guide').forEach(e=>e.classList.add('guided-secondary'));
  const detailsLibrary=$('candidate-details').closest('.result-library');
  const fold=document.createElement('details');fold.className='result-more';fold.innerHTML='<summary>후보별 자세한 근거 보기</summary>';detailsLibrary.before(fold);fold.append(detailsLibrary);
  // A failed comparison must remain readable while the input form itself is hidden.
  const error=$('form-error');results.append(error,$('progress-panel'));
  navigate(location.hash.slice(1),false);
})();
