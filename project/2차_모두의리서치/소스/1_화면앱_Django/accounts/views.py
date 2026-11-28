"""계정 화면 함수: 회원가입, 로그인, 로그아웃.

GET이면 빈 폼을 보여 주고, POST이면 폼으로 검사한 뒤
통과하면 다른 화면으로 보내고, 실패하면 오류와 함께 같은 화면을 다시 보여 준다.
"""
from django.contrib.auth import login, logout
from django.http import JsonResponse
from django.shortcuts import redirect, render
from django.utils.http import url_has_allowed_host_and_scheme

from . import usage
from .forms import LoginForm, SignupForm, invite_codes
from .models import Consent

CONSENT_VERSION = "v1-research"   # T2·T3 (PM 2026-11-15): 동의문 버전(signup.html 「이용 안내」)


# 회원가입: 성공하면 바로 로그인하고 모드 선택 화면으로 보낸다
def signup_view(request):
    if request.user.is_authenticated:  # 이미 로그인했으면 첫 화면으로
        return redirect("pages:index")

    if request.method == "POST":
        form = SignupForm(request.POST)
        if form.is_valid():
            user = form.save()  # 비밀번호는 해시로 바꿔 저장
            Consent.objects.create(user=user, version=CONSENT_VERSION, invite_code=form.cleaned_data.get("invite_code", ""))   # T2 동의 기록
            login(request, user)  # 가입 직후 로그인 상태로 만듦
            return redirect("pages:level")  # 새 사용자는 모드 선택부터
    else:
        form = SignupForm()

    return render(request, "accounts/signup.html", {"form": form, "invite_required": bool(invite_codes())})


# 로그인: 성공하면 첫 화면으로 보낸다
def login_view(request):
    if request.user.is_authenticated:
        return redirect("pages:index")

    if request.method == "POST":
        form = LoginForm(request, data=request.POST)
        if form.is_valid():
            login(request, form.get_user())  # 세션을 만들어 로그인 상태를 기억함
            nxt = request.GET.get("next", "")   # T2: 로그인이 필요한 화면에서 왔으면 그 화면으로 돌려보냄
            if nxt and url_has_allowed_host_and_scheme(nxt, allowed_hosts={request.get_host()}):
                return redirect(nxt)
            return redirect("pages:index")
    else:
        form = LoginForm(request)

    return render(request, "accounts/login.html", {"form": form})


# 로그아웃: 주소만 열어서는 로그아웃되지 않게 POST만 처리한다
def logout_view(request):
    if request.method == "POST":
        logout(request)
    return redirect("pages:index")


# T2·T3 (PM 2026-11-15): 오늘 남은 AI 길잡이 사용량(근거 리서치 화면이 읽음)
def ai_usage(request):
    return JsonResponse(usage.status(usage.who(request)))
