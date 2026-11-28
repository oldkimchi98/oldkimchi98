"""pages 앱 주소표: 주소 하나에 화면 함수 하나를 연결한다.

주소 뒤 쿼리 값(?id=, ?step=, ?q=)은 서버가 아니라 화면의 JS가 읽는다.
"""
from django.urls import path

from . import views
from .xlsx_export import export_xlsx   # 여러 회사 한꺼번에 + 엑셀 (PM 2026-11-15)

# 템플릿에서 {% url 'pages:learn' %}처럼 앱 이름을 붙여 부르기 위한 이름
app_name = "pages"

urlpatterns = [
    # 처음 들어와서 거치는 화면
    path("", views.index, name="index"),                  # 첫 화면 (서비스 소개)
    path("level/", views.level, name="level"),            # 모드 선택 (입문자/숙련자)
    path("quiz/", views.quiz, name="quiz"),               # 모드 추천 3문제

    # 왼쪽 메뉴가 있는 화면
    path("start/", views.start, name="start"),            # v0.39.48 새 메뉴 「무엇부터 하지?」 (질문 지도)
    path("home-beginner/", views.home_beginner, name="home_beginner"),  # 입문자 홈
    path("home-expert/", views.home_expert, name="home_expert"),        # 숙련자 홈
    path("stock/", views.stock, name="stock"),            # 종목·ETF 상세 (?id=종목)
    path("learn/", views.learn, name="learn"),            # 기초 학습 7단계 (?step=번호)
    path("glossary/", views.glossary, name="glossary"),   # 용어 사전 (?q=검색어)
    path("strategy/", views.strategy, name="strategy"),   # 투자 전략·적립식 계산기
    path("review/", views.review, name="review"),         # 보고서 평가
    path("chat/", views.chat, name="chat"),               # AI에게 질문 (?q=질문)
    path("export/xlsx/", export_xlsx, name="export_xlsx"),   # 여러 회사 한꺼번에 + 엑셀: 화면 표 → .xlsx
    path("research/", views.research, name="research"),   # 근거 리서치 (엔진 연결, 주소 # 뒤로 화면 전환)
    path("expert-mode/", views.expert_mode, name="expert_mode"),  # B+ 전문가 모드 (엔진 전문가 화면을 이 틀 안에)
]
