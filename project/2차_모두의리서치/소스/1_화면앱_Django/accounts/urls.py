"""accounts 앱 주소표: 로그인, 로그아웃, 회원가입.

계정 화면은 사이트에 하나뿐이라 app_name 없이 'login'처럼 바로 부른다.
"""
from django.urls import path

from . import views

urlpatterns = [
    path("login/", views.login_view, name="login"),      # 로그인
    path("logout/", views.logout_view, name="logout"),   # 로그아웃 (POST 전용)
    path("signup/", views.signup_view, name="signup"),   # 회원가입
    path("ai-usage/", views.ai_usage, name="ai_usage"),  # T2·T3 (PM 2026-11-15): 오늘 남은 AI 길잡이 사용량
]
