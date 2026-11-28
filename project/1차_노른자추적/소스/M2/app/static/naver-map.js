(() => {
'use strict';
const $=id=>document.getElementById('naver-'+id);
const views={};let loader=null,ready=false,serial=0;let growthSelected=new Set();
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
function syncGrowthSelection(){const v=views.growth;if(!v||!document.body.dataset.simple)return;for(const button of [...v.list.querySelectorAll('[data-choose-area]'),...v.detail.querySelectorAll('[data-choose-area]')]){const selected=growthSelected.has(button.dataset.chooseArea);button.textContent=selected?'선택 해제':'비교 후보에 추가';button.disabled=!selected&&growthSelected.size>=7;}for(const [id,item] of v.numberDots||[]){item.dot.classList.toggle('is-selected',growthSelected.has(id));}}
function chooseGrowth(c){const card=[...document.querySelectorAll('#growth-candidates .candidate')].find(n=>n.dataset.areaId===String(c.commercial_area_id));const box=card?.querySelector('input[type=checkbox]');if(box){box.click();syncGrowthSelection();}}
function redraw(mode){
 const v=views[mode];if(!v)return;
 v.list.replaceChildren();v.numberDots=new Map();const located=[];
 for(const c of v.candidates){const loc=c.location||{};const lat=Number(loc.latitude),lng=Number(loc.longitude);const valid=loc.latitude!=null&&loc.longitude!=null&&Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=33&&lat<=39&&lng>=124&&lng<=132;
 const a=el('a',c.commercial_area_name+(valid?'':' (좌표 없음 · 검색으로 확인)'));a.href='https://map.naver.com/p/search/'+encodeURIComponent((c.district_name||loc.district_name||'')+' '+c.commercial_area_name);a.target='_blank';a.rel='noopener noreferrer';const p=el('p');p.className='map-candidate-row';if(mode==='growth'&&c.rank){const badge=el('span',String(c.rank));badge.className='map-row-number';p.append(badge);}p.dataset.areaId=String(c.commercial_area_id||'');if(valid){p.dataset.lat=String(lat);p.dataset.lng=String(lng);}p.append(a);const neighborhood=(c.commercial_area_name.match(/[가-힣]+(?:동|읍|면)(?=지점|점|\s|$)/)||[])[0];if(neighborhood){const nearby=el('a','동네로 검색');nearby.href='https://map.naver.com/p/search/'+encodeURIComponent((c.district_name||loc.district_name||'')+' '+neighborhood);nearby.target='_blank';nearby.rel='noopener noreferrer';p.append(document.createTextNode(' · '),nearby);}if(valid&&ready){const center=el('button','지도에서 위치 보기');center.type='button';center.onclick=()=>{v.map.setCenter(new window.naver.maps.LatLng(lat,lng));v.map.setZoom(16);v.detail.replaceChildren(el('strong',c.commercial_area_name),el('p','상권 대표 좌표입니다. 업체명 검색 결과 및 개별 매물 위치와 다를 수 있습니다.'));v.canvas.scrollIntoView({block:'center'});};p.append(center);}if(v.select){const choose=el('button','비교 후보에 추가');choose.type='button';choose.dataset.chooseArea=String(c.commercial_area_id);choose.onclick=()=>v.select(c);p.append(choose);}v.list.append(p);if(valid)located.push({c,lat,lng});}
 if(mode==='growth')syncGrowthSelection();
 if(!ready){if(mode==='search'){v.visibleRows=[...v.list.querySelectorAll('.map-candidate-row')];v.listPage=0;paginateCandidates(v);syncSelection();}v.status.textContent=v.candidates.length?'Client ID를 연결하면 후보 지도가 표시됩니다. 지금은 상권명 검색 링크를 사용할 수 있습니다.':'분석을 실행하면 후보 위치가 나타납니다.';return;}
 if(v.map){for(const marker of v.markers)marker.setMap(null);v.markers=[];}
 try{
 const sdk=window.naver.maps;
 if(!v.map){v.canvas.querySelector('.simple-map-placeholder')?.remove();v.map=new sdk.Map(v.canvas,{center:new sdk.LatLng(37.5665,126.978),zoom:11});if(mode==='search')sdk.Event.addListener(v.map,'idle',()=>visibleCandidates(v));if(mode==='stores')sdk.Event.addListener(v.map,'click',event=>{if(document.getElementById('store-map-pick')?.checked&&event.coord)window.storeExplorer?.pickPoint(event.coord.lat(),event.coord.lng());});}
 if(v.anchorMarker){v.anchorMarker.setMap(null);v.anchorMarker=null;}if(v.radiusCircle){v.radiusCircle.setMap(null);v.radiusCircle=null;}
 if(v.canvas.clientWidth&&sdk.Size)v.map.setSize?.(new sdk.Size(v.canvas.clientWidth,v.canvas.clientHeight));
 const anchor=v.anchor;let anchorPosition=null;
 if(anchor&&anchor.latitude!=null&&anchor.longitude!=null){anchorPosition=new sdk.LatLng(Number(anchor.latitude),Number(anchor.longitude));const label=el('div','基準'.replace('基準','기준 상권'));label.style.cssText='background:#a52a2a;color:white;border:2px solid white;border-radius:8px;padding:6px;font-weight:bold;white-space:nowrap';v.anchorMarker=new sdk.Marker({map:v.map,position:anchorPosition,title:anchor.commercial_area_name,icon:{content:label}});sdk.Event.addListener(v.anchorMarker,'click',()=>{v.detail.replaceChildren(el('strong',anchor.commercial_area_name+' · 기준 상권'),el('p',`대표 좌표 기준 반경 ${v.radius}m입니다. 개별 점포 위치가 아닙니다.`));});v.radiusCircle=new sdk.Circle({map:v.map,center:anchorPosition,radius:v.radius,strokeColor:'#a52a2a',strokeOpacity:0.7,fillColor:'#a52a2a',fillOpacity:0.08});}
 const bounds=new sdk.LatLngBounds();
 for(const {c,lat,lng} of located){const position=new sdk.LatLng(lat,lng);bounds.extend(position);const dot=el('span');dot.className='map-candidate-dot';if(mode==='growth'){dot.classList.add('numbered-map-dot');dot.textContent=String(c.rank||'');}if(mode==='search'){dot.classList.add('numbered-map-dot');dot.dataset.areaId=String(c.commercial_area_id||'');}dot.setAttribute('aria-label',c.commercial_area_name);const marker=new sdk.Marker({map:v.map,position,title:c.commercial_area_name,icon:{content:dot,anchor:new sdk.Point(['search','growth'].includes(mode)?11:5,['search','growth'].includes(mode)?11:5)}});sdk.Event.addListener(marker,'mouseover',()=>dot.classList.add('is-highlighted'));sdk.Event.addListener(marker,'mouseout',()=>dot.classList.remove('is-highlighted'));v.markers.push(marker);if(['search','growth'].includes(mode)){v.numberDots??=new Map();v.numberDots.set(String(c.commercial_area_id),{dot,marker});}sdk.Event.addListener(marker,'click',()=>{v.canvas.querySelectorAll('.map-candidate-dot.is-selected').forEach(n=>n.classList.remove('is-selected'));dot.classList.add('is-selected');v.detail.replaceChildren(el('strong',c.commercial_area_name),el('p',v.mode==='stores'?`${c.address||''} · 직선거리 ${c.distance_m}m · 2026년 6월 기록, 현재 영업 여부 현장 확인`:`${c.is_new_site?'입지 여건 참고 점수':'업종 비교 참고 점수'}: ${c.is_new_site?(c.location_score?.value??'미산출'):(c.scores?.total??'미산출')} · 상권 대표 위치이며 개별 매물이 아닙니다.`),el('p','현장 확인: 고객 흐름, 경쟁점, 공실, 접근성과 실제 임대조건을 확인하세요.'));if(v.select){const choose=el('button','이 상권을 비교 후보에 추가');choose.type='button';choose.dataset.chooseArea=String(c.commercial_area_id);choose.onclick=()=>v.select(c);v.detail.append(choose);syncSelection();syncGrowthSelection();}v.detail.scrollIntoView({block:'nearest'});});}
 if(anchorPosition){v.map.setCenter(anchorPosition);v.map.setZoom(v.radius>=1000?13:15);}else if(located.length===1){v.map.setCenter(new sdk.LatLng(located[0].lat,located[0].lng));v.map.setZoom(15);}else if(located.length>1){v.fitBounds=bounds;v.map.fitBounds(bounds);requestAnimationFrame(()=>{resizeView(v);v.map.fitBounds(bounds);});}
 v.status.textContent=anchorPosition?`${anchor.commercial_area_name} 기준 위치 · 반경 ${v.radius}m · 개별 점포 ${located.length}곳 표시 (주변 점포 확인 후 갱신)`:`지도 표시 ${located.length}곳 / 후보 ${v.candidates.length}곳 · 마커를 누르면 방문 확인사항을 볼 수 있습니다.`;
 if(mode==='search'){visibleCandidates(v);syncSelection();}if(mode==='growth')syncGrowthSelection();
 }catch{v.status.textContent='지도 표시 실패: Client ID와 등록 주소를 확인하세요. 검색 링크는 계속 사용할 수 있습니다.';}
}
function visibleCandidates(v){
 if(!v.map||v.mode!=='search'||!v.map.getBounds)return;
 const bounds=v.map.getBounds();if(!bounds||!bounds.hasLatLng)return;
 const visibleRows=[];let count=0;
 for(const row of v.list.querySelectorAll('.map-candidate-row')){const valid=row.dataset.lat!==undefined&&row.dataset.lng!==undefined;const visible=valid&&bounds.hasLatLng(new window.naver.maps.LatLng(Number(row.dataset.lat),Number(row.dataset.lng)));row.hidden=!visible;if(visible){visibleRows.push(row);count++;let badge=row.querySelector('.map-row-number');if(!badge){badge=el('span');badge.className='map-row-number';row.prepend(badge);}badge.textContent=String(count);const item=v.numberDots?.get(row.dataset.areaId);if(item){item.dot.textContent=String(count);item.marker.setVisible?.(true);}}else{const item=v.numberDots?.get(row.dataset.areaId);if(item){item.dot.textContent='';item.marker.setVisible?.(false);}}}
 const viewportKey=JSON.stringify(visibleRows.map(row=>row.dataset.areaId));
 if(v.viewportKey!==viewportKey){v.listPage=0;v.viewportKey=viewportKey;}
 v.visibleRows=visibleRows;paginateCandidates(v);
 v.list.querySelector('.map-viewport-empty')?.remove();
 if(!count){const empty=el('p','현재 지도 범위에는 후보가 없습니다. 지도를 이동하거나 축소해 보세요.');empty.className='map-viewport-empty';v.list.append(empty);}
 v.status.textContent=`현재 지도 안의 후보 ${count}곳 / 검색 범위 전체 ${v.candidates.length}곳 · 상권명 가나다순 (추천 순위 아님) · 지도 이동·확대·축소에 따라 아래 목록이 바뀝니다.`;
}
function paginateCandidates(v){
 const rows=v.visibleRows||[],size=12,pages=Math.max(1,Math.ceil(rows.length/size));
 v.listPage=Math.max(0,Math.min(v.listPage||0,pages-1));
 const start=v.listPage*size;
 rows.forEach((row,index)=>{row.hidden=index<start||index>=start+size;});
 v.list.querySelectorAll('.map-list-pagination').forEach(n=>n.remove());
 if(!rows.length)return;
 const controls=()=>{
  const nav=el('nav');nav.className='map-list-pagination';nav.setAttribute('aria-label','지도 후보 목록 페이지');
  const previous=el('button','이전'),next=el('button','다음');previous.type=next.type='button';
  previous.disabled=v.listPage===0;next.disabled=v.listPage===pages-1;
  const change=delta=>{v.listPage+=delta;paginateCandidates(v);};
  previous.onclick=()=>change(-1);next.onclick=()=>change(1);
  nav.append(previous,el('span',`${start+1}–${Math.min(start+size,rows.length)} / ${rows.length}곳 · ${v.listPage+1}/${pages}페이지`),next);return nav;
 };
 v.list.prepend(controls());if(pages>1)v.list.append(controls());
}
function update(mode,candidates){if(!views[mode])return;views[mode].candidates=mode==='search'?[...candidates].sort((a,b)=>String(a.commercial_area_name||"" ).localeCompare(String(b.commercial_area_name||""),"ko")||String(a.district_name||a.location?.district_name||"").localeCompare(String(b.district_name||b.location?.district_name||""),"ko")||String(a.commercial_area_id||"").localeCompare(String(b.commercial_area_id||""),"ko")):candidates;views[mode].detail.replaceChildren();redraw(mode);}
function resizeView(v){
 if(!v.map||!v.canvas.clientWidth||!v.canvas.clientHeight)return;
 const sdk=window.naver.maps;
 if(sdk.Size&&v.map.setSize)v.map.setSize(new sdk.Size(v.canvas.clientWidth,v.canvas.clientHeight));
 else sdk.Event.trigger(v.map,'resize');
 if(v.mode==='search')visibleCandidates(v);
}
function resize(){Object.values(views).forEach(resizeView);}
const mapResizeObserver=new ResizeObserver(entries=>{for(const entry of entries){const v=Object.values(views).find(v=>v.canvas===entry.target);if(v)resizeView(v);}});

let selectedAreas=new Set();
function syncSelection(){const v=views.search;if(!v)return;for(const button of [...v.list.querySelectorAll('[data-choose-area]'),...v.detail.querySelectorAll('[data-choose-area]')]){const selected=selectedAreas.has(button.dataset.chooseArea);button.disabled=selected||selectedAreas.size>=7;button.textContent=selected?'선택됨':'비교 후보에 추가';}for(const [id,item] of v.numberDots||[]){item.dot.classList.toggle('is-selected',selectedAreas.has(id));}}
window.candidateMaps={update,growthSelection(ids){growthSelected=new Set(ids.map(String));syncGrowthSelection();},focus(mode,id){const v=views[mode];const c=v?.candidates.find(c=>String(c.commercial_area_id)===String(id));if(!c)return;const loc=c.location||{};if(v.map&&loc.latitude!=null&&loc.longitude!=null){v.map.setCenter(new window.naver.maps.LatLng(Number(loc.latitude),Number(loc.longitude)));v.map.setZoom(16);}v.detail.replaceChildren(el('strong',c.commercial_area_name),el('p',ready?'상권 대표 위치입니다. 개별 매물 위치는 현장에서 확인하세요.':'지도 연결 설정에서 Client ID를 입력하세요. 아래 검색 링크로도 위치를 확인할 수 있습니다.'));const card=[...document.querySelectorAll('#growth-candidates .candidate')].find(n=>n.dataset.areaId===String(id));card?.classList.add('is-map-focused');setTimeout(()=>card?.classList.remove('is-map-focused'),1800);},selection(ids){selectedAreas=new Set(ids.map(String));syncSelection();},anchor(candidate,radius){views.stores.anchor=candidate;views.stores.radius=Number(radius);redraw("stores");},search(items,select){views.search.select=select;update('search',items.map(i=>({...i,location:{latitude:i.latitude,longitude:i.longitude,district_name:i.district_name}})));}};
for(const mode of ['comparison','growth','search','stores']){const pane=document.getElementById(mode+'-pane');const section=el('section');section.className='candidate-map-section candidate-map-'+mode;section.append(el('h3',mode==='search'?'지도에서 관심 상권을 골라보세요.':mode==='stores'?'확인된 개별 점포 위치 · 2026년 6월':'현장방문 후보 지도'));const status=el('p');status.setAttribute('role','status');const canvas=el('div');canvas.className='candidate-map-canvas';canvas.id=mode+'-naver-map';const detail=el('div'),list=el('div');detail.className='map-candidate-detail';list.className='map-candidate-list';section.append(status,canvas,detail,list);if(mode==='stores'){document.getElementById('store-nearby-results').append(section);}else if(mode==='search'){const d=el('details');d.open=true;d.append(el('summary','지도에서 찾기 · 관심 상권을 골라보세요'));d.append(section);document.getElementById('candidate-map-slot').append(d);d.addEventListener('toggle',()=>setTimeout(resize,50));}else if(mode==='comparison')document.getElementById('results-panel').prepend(section);else document.getElementById('growth-candidates').before(section);views[mode]={mode,status,canvas,detail,list,candidates:[],markers:[],map:null,select:document.body.dataset.simple&&mode==='growth'?chooseGrowth:null};mapResizeObserver.observe(canvas);redraw(mode);}
const storageKey='commercial-naver-client-id-v1';
$('save').onclick=()=>{const id=$('id').value.trim();if(!/^[A-Za-z0-9_-]{3,100}$/.test(id)){$('status').textContent='올바른 Client ID를 입력하세요.';return;}try{localStorage.setItem(storageKey,id);$('status').textContent='지도 Client ID를 이 브라우저에 저장했습니다.';}catch{$('status').textContent='브라우저 저장을 사용할 수 없습니다.';}};
$('load').onclick=()=>{try{const id=localStorage.getItem(storageKey);if(!id){$('status').textContent='저장된 지도 ID가 없습니다.';return;}$('id').value=id;$('status').textContent='저장 ID를 불러왔습니다. 지도 연결을 누르세요.';}catch{$('status').textContent='저장 ID를 불러오지 못했습니다.';}};
$('clear').onclick=()=>{try{localStorage.removeItem(storageKey);$('id').value='';$('status').textContent='저장 ID 삭제됨. 이미 연결한 지도는 새로고침하면 해제됩니다.';}catch{$('status').textContent='저장 ID 삭제에 실패했습니다.';}};
$('connect').onclick=()=>{
 const id=$('id').value.trim();if(!/^[A-Za-z0-9_-]{3,100}$/.test(id)){$('status').textContent='발급받은 Client ID를 입력하세요. Client Secret은 입력하지 않습니다.';return;}
 if(ready){$('status').textContent='이미 연결했습니다. 다른 ID를 사용하려면 새로고침하세요.';return;}
 const current=++serial;if(loader)loader.remove();$('connect').disabled=true;$('status').textContent='네이버지도 연결 중…';
 let timer;const finish=(success)=>{if(current!==serial)return;clearTimeout(timer);$('connect').disabled=false;ready=success;$('status').textContent=success?'지도 연결 완료 · 후보와 주변 점포 위치를 표시합니다.':'지도 연결 실패: Dynamic Map 사용 설정과 Web 서비스 URL에 '+location.origin+' 등록 여부를 확인하세요.';for(const mode of Object.keys(views))redraw(mode);};
 window.navermap_authFailure=()=>finish(false);loader=document.createElement('script');loader.src='https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId='+encodeURIComponent(id);loader.onload=()=>finish(Boolean(window.naver?.maps?.Map));loader.onerror=()=>finish(false);timer=setTimeout(()=>finish(false),15000);document.head.append(loader);
};
document.getElementById('store-workspace')?.addEventListener('toggle',()=>setTimeout(resize,50));
window.addEventListener('hashchange',()=>setTimeout(resize,50));window.addEventListener('resize',resize);for(const mode of ['comparison','growth'])document.getElementById(mode+'-tab').addEventListener('click',()=>setTimeout(resize,50));
})();
