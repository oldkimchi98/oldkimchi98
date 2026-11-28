"""프로젝트 주소표: 들어온 주소를 보고 어느 앱이 처리할지 나눈다."""
from django.contrib import admin
from django.urls import include, path

from pages import engine_proxy

urlpatterns = [
    path("api/<path:sub>", engine_proxy.forward),   # 근거 리서치 화면 → 모두의리서치 엔진 전달
    path("engine/expert", engine_proxy.expert_page),             # B+ 전문가 모드: 엔진 전문가 화면(iframe 속)
    path("engine-static/<str:name>", engine_proxy.engine_static),  # B+ 전문가 모드: 그 화면의 css·js
    path("admin/", admin.site.urls),               # 관리자 화면 (회원 목록 확인 등)
    path("accounts/", include("accounts.urls")),   # 로그인·로그아웃·회원가입
    path("", include("pages.urls")),               # 나머지 화면 전부 (첫 화면, 학습, 종목 등)
]
