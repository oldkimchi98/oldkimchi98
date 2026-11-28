"""프로젝트 설정 파일.

비밀 값(SECRET_KEY 등)은 코드에 두지 않고 .env 파일에서 읽는다.
내 PC 개발과 외부 배포는 .env의 DEBUG 값 하나로 나뉜다.
  - DEBUG=True  : 내 PC에서 개발할 때 (오류 화면 자세히, static 자동 제공)
  - DEBUG=False : 외부에 배포할 때 (오류 내용 숨김, https 보안 설정 켬)
"""
from pathlib import Path

from decouple import Csv, config

# 프로젝트 맨 위 폴더 (manage.py가 있는 곳)
BASE_DIR = Path(__file__).resolve().parent.parent


# ── 보안·실행 환경 ────────────────────────────────

# 세션·비밀번호 재설정 등에 쓰는 비밀 키 (.env에서 읽음)
SECRET_KEY = config("SECRET_KEY")

# 개발 모드 여부. 배포 서버에서는 반드시 False
DEBUG = config("DEBUG", default=False, cast=bool)

# 접속을 허용할 주소 목록. 여기 없는 주소로 들어오면 400 오류
ALLOWED_HOSTS = config("ALLOWED_HOSTS", default="127.0.0.1,localhost", cast=Csv())

# 로그인처럼 POST를 보내는 폼을 https 주소에서 쓸 수 있게 허용하는 목록
# 임시 공개 주소(trycloudflare)는 기본값, 배포 주소는 .env에 더한다
CSRF_TRUSTED_ORIGINS = config(
    "CSRF_TRUSTED_ORIGINS", default="https://*.trycloudflare.com", cast=Csv()
)


# ── 앱 등록 ──────────────────────────────────────

INSTALLED_APPS = [
    "django.contrib.admin",         # 관리자 화면 (/admin/)
    "django.contrib.auth",          # 회원·로그인 기능
    "django.contrib.contenttypes",  # 모델 종류 관리 (관리자·권한이 사용)
    "django.contrib.sessions",      # 로그인 상태 기억 (세션)
    "django.contrib.messages",      # 한 번만 보여 주는 안내 문구
    "django.contrib.staticfiles",   # CSS·JS·이미지 같은 정적 파일 관리
    "pages",                        # 모두의 리서치 화면 앱
    "accounts",                     # 로그인·회원가입 앱
]

# 요청이 화면 함수에 닿기 전·후에 거치는 처리 단계 (보안, 세션, 로그인 등)
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

# 프로젝트 주소표 위치
ROOT_URLCONF = "stocknote.urls"

# 템플릿 설정: 각 앱의 templates 폴더에서 HTML을 찾는다 (APP_DIRS)
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",       # 템플릿에서 request 사용
                "django.contrib.auth.context_processors.auth",      # 템플릿에서 user 사용
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

# 배포 서버가 Django를 실행할 때 부르는 입구 (stocknote/wsgi.py)
WSGI_APPLICATION = "stocknote.wsgi.application"


# ── 데이터베이스 ─────────────────────────────────

# 회원·세션은 이 DB에 저장된다. 화면 데이터는 아직 static/pages/js/data.js에 있다.
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    }
}


# ── 비밀번호 규칙 ────────────────────────────────

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},  # 아이디와 비슷하면 안 됨
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},           # 8자 이상
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},          # 흔한 비밀번호 금지
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},         # 숫자만은 금지
]


# ── 언어·시간 ────────────────────────────────────

LANGUAGE_CODE = "ko-kr"     # 관리자 화면·기본 오류 문구를 한국어로
TIME_ZONE = "Asia/Seoul"    # 한국 시간
USE_I18N = True
USE_TZ = True


# ── 정적 파일 (CSS, JS, 이미지) ──────────────────

# 브라우저가 정적 파일을 받을 주소 앞부분: /static/...
STATIC_URL = "static/"

# 배포용: collectstatic 명령이 모든 앱의 static 파일을 한곳에 모으는 폴더
# 배포 서버(웹 서버)가 이 폴더를 /static/ 주소로 직접 내보낸다
STATIC_ROOT = BASE_DIR / "staticfiles"

# ── 모두의리서치 엔진 연결 ────────────────────────

# 근거 리서치 화면이 부르는 엔진 주소. 화면의 /api/... 요청을 Django가 이 주소로 대신 전달한다.
# 엔진 기본 4395, 엔진 없이 연습할 때는 인계 묶음의 연습용 서버 4396
MRN_ENGINE_URL = config("MRN_ENGINE_URL", default="http://127.0.0.1:4395").rstrip("/")

# 모델의 기본 id 칸 종류
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"


# ── 배포용 보안 설정 (DEBUG=False일 때만) ─────────


# ── 가입·계정별 기록·AI 사용 한도 (T2·T3 (PM 2026-11-15)) ─────────
LOGIN_URL = "login"
# True면 근거 리서치·전문가 모드·엔진 창구(/api/)를 로그인한 사람만 씀(배포). PM PC 시연은 False도 가능
MRN_REQUIRE_LOGIN = config("MRN_REQUIRE_LOGIN", default=False, cast=bool)
# 초대 코드(쉼표로 여러 개). 비어 있으면 코드 없이 가입(동의는 항상 필수)
MRN_INVITE_CODES = [c for c in config("MRN_INVITE_CODES", default="", cast=Csv()) if c]
# 지금까지의 엔진 기록(브라우저 쿠키)을 그대로 이어 쓸 아이디(예: PM)
MRN_LEGACY_OWNER_USERS = [c for c in config("MRN_LEGACY_OWNER_USERS", default="", cast=Csv()) if c]
# 계정별 엔진 기록 값을 만들 때 쓰는 비밀 값(비우면 SECRET_KEY). 한번 정하면 바꾸지 않음(바꾸면 계정 기록이 안 보임)
MRN_OWNER_SALT = config("MRN_OWNER_SALT", default="")
# AI 길잡이 한도: 사람마다 하루 호출 수 · 하루 AI 응답 시간(초) · 전체 이번 달 호출 수 (먼저 닿는 쪽에서 멈춤)
AI_DAILY_CALLS = config("AI_DAILY_CALLS", default=30, cast=int)
AI_DAILY_SECONDS = config("AI_DAILY_SECONDS", default=600, cast=int)
AI_MONTHLY_CALLS = config("AI_MONTHLY_CALLS", default=3000, cast=int)

if not DEBUG:
    SESSION_COOKIE_SECURE = True    # 로그인 쿠키를 https에서만 보냄
    CSRF_COOKIE_SECURE = True       # 보안 값 쿠키를 https에서만 보냄
    SECURE_SSL_REDIRECT = config("SECURE_SSL_REDIRECT", default=True, cast=bool)  # http로 오면 https로 보냄
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")  # 배포 서버 앞단이 https를 처리했음을 알아봄
