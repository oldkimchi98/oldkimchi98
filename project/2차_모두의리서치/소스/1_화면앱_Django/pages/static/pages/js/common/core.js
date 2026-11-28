// 공통 기본: 저장소(모드·진도 기억), 주소 도우미, 작은 도우미 함수

/* ---------- 1. 저장소: 사용자가 고른 모드과 학습 진도를 브라우저에 기억 ---------- */
const Store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 시크릿 창 등에서는 저장 생략 */ }
  },
};
const getLevel = () => Store.get('level', 'beginner');   // 'beginner' 또는 'expert'
// 시연: 숙련자 홈 숨김 (PM 2026-11-13) — 숙련자 홈은 임시 데이터라 시연에서 빼고, 숙련자의 홈은 근거 리서치로
const homeUrl = () => getLevel() === 'expert' ? URLS.research : URLS[`home_${getLevel()}`];
// 시연: AI에게 질문 숨김 (PM 2026-11-15) — 아직 AI에 연결되지 않은 임시 화면이라, 질문은 모두 근거 리서치(엔진)로 보낸다
URLS.chat = URLS.research;

/* ---------- 2. 작은 도우미 ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const param = (name) => new URLSearchParams(location.search).get(name);   // 주소창 ?name=값 읽기
const arrow = (up) => (up ? '▲' : '▼');                                  // 색만으로 뜻을 전하지 않도록 기호 함께 표시
const tempTag = '<span class="temp" title="실제 데이터가 아닌 예시 값입니다">임시</span>';
