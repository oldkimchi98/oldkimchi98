(() => {
'use strict';
const $=id=>document.getElementById('personal-ai-'+id);
let generation=0;
const links={openai:'https://platform.openai.com/api-keys',anthropic:'https://platform.claude.com/settings/keys',google:'https://aistudio.google.com/apikey'};
function invalidate(){generation++;$('status').textContent='개인 API 변경됨 · 연결 테스트 전 · 기본 분석 정상 사용';}
$('provider').onchange=()=>{$('doc').href=links[$('provider').value];$('key').value='';$('model').value='';invalidate();};
$('key').oninput=invalidate;$('model').oninput=invalidate;
const storageKey='commercial-personal-ai-session-v1';
$('save').onclick=()=>{if(!$('key').value.trim()||!$('model').value.trim()){$('status').textContent='키와 모델을 먼저 입력하세요.';return;}try{sessionStorage.setItem(storageKey,JSON.stringify({provider:$('provider').value,model:$('model').value.trim(),key:$('key').value.trim()}));$('status').textContent='현재 탭에 저장했습니다. 탭을 닫으면 저장이 종료됩니다.';}catch{$('status').textContent='브라우저 저장을 사용할 수 없습니다.';}};
$('load').onclick=()=>{try{const raw=sessionStorage.getItem(storageKey);if(!raw){$('status').textContent='저장된 개인 API 설정이 없습니다.';return;}const data=JSON.parse(raw);if(!links[data.provider]||typeof data.key!=='string'||typeof data.model!=='string')throw new Error();$('provider').value=data.provider;$('doc').href=links[data.provider];$('model').value=data.model;$('key').value=data.key;generation++;$('status').textContent='저장값을 불러왔습니다. 연결 테스트로 확인하세요.';}catch{$('status').textContent='저장값을 불러오지 못했습니다.';}};
$('clear').onclick=()=>{$('key').value='';generation++;try{sessionStorage.removeItem(storageKey);$('status').textContent='키와 저장값을 삭제했습니다. 기본 분석 사용 중';}catch{$('status').textContent='입력 키 삭제됨. 브라우저 저장값 삭제는 실패했습니다.';}};
$('test').onclick=async()=>{const key=$('key').value.trim(),model=$('model').value.trim();if(!key||!model){$('status').textContent='API 키와 모델 이름을 입력하세요. 기본 분석은 계속 사용할 수 있습니다.';return;}const current=generation;$('test').disabled=true;$('status').textContent='연결 확인 중…';try{const response=await fetch('/api/v1/personal-ai/test',{method:'POST',headers:{'Content-Type':'application/json','X-Personal-AI-Key':key},body:JSON.stringify({provider:$('provider').value,model})});const data=await response.json();if(!response.ok)throw new Error(typeof data.detail==='string'?data.detail:'입력값을 확인하세요.');if(current===generation)$('status').textContent='연결 확인 완료 · '+data.provider+' / '+data.model+' · '+data.answer+' (현재 상권 분석에는 자동 적용되지 않습니다)';}catch(e){if(current===generation)$('status').textContent=e.message+' · 기존 분석은 정상 사용 가능합니다.';}finally{$('test').disabled=false;}};
window.addEventListener('pagehide',()=>{$('key').value='';});
})();
