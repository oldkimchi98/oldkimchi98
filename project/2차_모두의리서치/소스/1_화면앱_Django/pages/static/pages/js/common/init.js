// 공통 시작: 페이지가 준비되면 화면 틀 그리기와 문장 줄바꿈 실행

// 처음 화면 + 나중에 추가되는 내용(채팅 답변, 평가 결과 등)에도 자동 적용
document.addEventListener('DOMContentLoaded', () => {
  renderLayout();
  breakSentences();
  magnetic();        // data-magnetic 버튼에 마그네틱 효과 연결 (ui.js)
  new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && breakSentences(n))))
    .observe(document.body, { childList: true, subtree: true });
});
