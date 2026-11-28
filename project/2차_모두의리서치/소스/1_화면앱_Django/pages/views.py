"""pages 앱 화면 함수: 요청(request)을 받아 템플릿을 그려 돌려준다.

지금은 템플릿만 돌려주고, 화면 속 데이터는 브라우저의 JS가 data.js로 채운다.
"""
from django.conf import settings
from django.contrib.auth.views import redirect_to_login
from django.shortcuts import render


def _login_gate(view):   # T2·T3 (PM 2026-11-15): MRN_REQUIRE_LOGIN=True면 로그인한 사람만
    def wrapped(request, *a, **kw):
        if getattr(settings, "MRN_REQUIRE_LOGIN", False) and not request.user.is_authenticated:
            return redirect_to_login(request.get_full_path())
        return view(request, *a, **kw)
    return wrapped


# ── 처음 들어와서 거치는 화면 ──

# 첫 화면: 서비스 소개, 로그인 버튼, 시작하기 버튼
def index(request):
    return render(request, "pages/index.html")


# 모드 선택: 입문자/숙련자 중 하나를 고른다
def level(request):
    return render(request, "pages/level.html")


# 모드 추천: 3문제로 알맞은 모드를 추천한다
def quiz(request):
    return render(request, "pages/quiz.html")


# ── 왼쪽 메뉴가 있는 화면 ──

# v0.39.48 새 메뉴 첫 칸 「무엇부터 하지?」: 궁금한 것 7가지 → 그 일을 하는 화면으로 바로 가는 질문 지도 (데이터 없음)
def start(request):
    return render(request, "pages/start.html")


# 입문자 홈: 학습 로드맵, 쉬운 시장 요약
def home_beginner(request):
    return render(request, "pages/home-beginner.html")


# 숙련자 홈: 시장 지표, 관심 종목 표, AI 요약
def home_expert(request):
    return render(request, "pages/home-expert.html")


# 종목·ETF 상세: 가격·예측 차트, 종목 정보, 구성 종목
def stock(request):
    return render(request, "pages/stock.html")


# 기초 학습: ETF 입문 7단계 참고서와 용어 사전 패널
def learn(request):
    return render(request, "pages/learn.html")


# 용어 사전: 입문·숙련자 용어 검색
def glossary(request):
    return render(request, "pages/glossary.html")


# 투자 전략: 장기 투자 원칙과 적립식 계산기
def strategy(request):
    return render(request, "pages/strategy.html")


# 보고서 평가: 파일 올리기 → 평가 중 → 결과
def review(request):
    return render(request, "pages/review.html")


# AI에게 질문: 질문과 (임시) 답변·근거 문서
def chat(request):
    return render(request, "pages/chat.html")


# 근거 리서치: 질문 카드 → 엔진 실행 → 답 카드·근거 확인서 (실제 엔진 결과, /api/는 engine_proxy가 전달)
@_login_gate
def research(request):
    # 「전문가 모드 열기」 링크용 엔진 주소(B13). 전문가 모드는 엔진 화면이라 프록시가 아니라 엔진 주소로 바로 연다
    return render(request, "pages/research.html", {"engine_url": settings.MRN_ENGINE_URL})


# B+ 전문가 모드 (PM 추가 2026-11-13): 엔진 전문가 화면을 이 화면 틀 안에 보인다
@_login_gate
def expert_mode(request):
    return render(request, "pages/expert-mode.html")
