// 투자 전략 화면 전용 동작

// 숙련자에게는 원칙 카드를 전문용어로 짧게 보여 준다. 입문자 문구는 HTML에 그대로 둔다(기본값).
const EXPERT_RULES = {
  hold: ['장기 보유 (Buy & Hold)', '보유 기간 10년 이상. 복리 효과 극대화, 매매 회전율·거래비용 최소화.'],
  spread: ['분산 투자 (Diversification)', '지수 ETF로 개별 종목의 비체계적 위험 축소. 국내·해외 혼합 시 국가 위험 분산, 환노출 여부 확인.'],
  cost: ['총보수(TER) 최소화', '동일 기초지수라면 TER·추적 오차가 낮은 상품 선택. TER 0.07% vs 0.25%, 20년 누적 약 330만 원 차이.'],
};
if (getLevel() === 'expert') {
  document.querySelectorAll('[data-rule]').forEach((card) => {
    const [title, desc] = EXPERT_RULES[card.dataset.rule];
    card.querySelector('h2').textContent = title;
    card.querySelector('p').textContent = desc;
  });
}

const won =(n) => Math.round(n).toLocaleString('ko-KR') + '원';
// 매달 적립 복리 공식: 월 수익률 r, 개월 수 n일 때 미래 금액 = 월 금액 × ((1+r)^n − 1) / r
const future = (m, years, ratePct) => {
  const r = ratePct / 100 / 12, n = years * 12;
  return r === 0 ? m * n : m * ((1 + r) ** n - 1) / r;
};
function calc() {
  const v = (id) => Number(document.getElementById(id).value) || 0;
  const withFee = future(v('monthly'), v('years'), v('rate') - v('fee'));
  const noFee = future(v('monthly'), v('years'), v('rate'));
  document.getElementById('total').textContent = won(withFee);
  document.getElementById('principal').textContent = won(v('monthly') * v('years') * 12);
  document.getElementById('feeLoss').textContent = won(noFee - withFee);
}
document.getElementById('calcForm').addEventListener('input', calc);   // 입력할 때마다 다시 계산
calc();
