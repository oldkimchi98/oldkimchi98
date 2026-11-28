"""계정 입력 폼: 회원가입·로그인 값의 유효성 검사를 맡는다.

- SignupForm: Django 기본 회원가입 폼(UserCreationForm)에 아이디 규칙을 더한 것
- LoginForm: Django 기본 로그인 폼(AuthenticationForm)에 오류 문구만 바꾼 것
"""
import hmac

from django import forms
from django.conf import settings
from django.contrib.auth.forms import AuthenticationForm, UserCreationForm
from django.contrib.auth.models import User


# 회원가입 폼: 아이디, 비밀번호, 비밀번호 확인 3칸
class SignupForm(UserCreationForm):
    # 비밀번호 두 칸이 다를 때 보여 줄 문구
    error_messages = {
        **UserCreationForm.error_messages,
        "password_mismatch": "비밀번호가 서로 다릅니다.",
    }

    class Meta(UserCreationForm.Meta):
        model = User            # 회원은 Django 기본 User 모델(auth_user 표)에 저장
        fields = ("username",)  # 비밀번호 칸은 부모 폼이 따로 만든다

    # T2·T3 (PM 2026-11-15): 초대 코드(설정에 코드가 있을 때만 필수) + 이용 안내·개인정보 동의(항상 필수)
    invite_code = forms.CharField(required=False, max_length=40)
    agree = forms.BooleanField(required=True, error_messages={"required": "이용 안내와 개인정보 처리에 동의해 주세요."})

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # 빈칸으로 보냈을 때 문구
        for name in ("username", "password1", "password2"):
            self.fields[name].error_messages["required"] = "아이디와 비밀번호를 입력해 주세요."

    # 아이디 검사: 30자 제한, 대소문자만 다른 아이디도 중복으로 본다
    def clean_username(self):
        username = self.cleaned_data["username"].strip()
        if len(username) > 30:
            raise forms.ValidationError("아이디는 30자까지 쓸 수 있습니다.")
        if User.objects.filter(username__iexact=username).exists():
            raise forms.ValidationError("이미 사용 중인 아이디입니다.")
        return username

    def clean_invite_code(self):
        code = (self.cleaned_data.get("invite_code") or "").strip()
        codes = invite_codes()
        if codes and not any(hmac.compare_digest(code.encode(), c.encode()) for c in codes):
            raise forms.ValidationError("초대 코드가 맞지 않습니다.")
        return code


def invite_codes():   # T2·T3 (PM 2026-11-15)
    return [c.strip() for c in getattr(settings, "MRN_INVITE_CODES", []) if c and c.strip()]


# 로그인 폼: 아이디·비밀번호가 맞는지 확인한다
class LoginForm(AuthenticationForm):
    # 무엇이 틀렸는지 구분하지 않는다: 가입된 아이디를 알아내는 데 쓰일 수 있어서
    error_messages = {
        **AuthenticationForm.error_messages,
        "invalid_login": "아이디 또는 비밀번호가 맞지 않습니다.",
    }
