# 모두의 리서치 (Django 버전)

원래 정적 HTML(`웹 코딩 파일`)이던 화면을 Django 구조로 옮긴 프로젝트입니다.

## 실행 방법

### 가장 쉬운 방법: `서버켜기.bat` 더블클릭
- 처음 실행이면 가상환경 생성과 패키지 설치까지 자동으로 합니다.
- 창에 PC 주소와 휴대폰 주소가 나옵니다.

| 기기 | 주소 |
|---|---|
| 이 PC | http://127.0.0.1:8000/ |
| 휴대폰 (PC와 같은 와이파이) | http://(PC의 IPv4 주소):8000/ 예) http://192.168.0.44:8000/ |

- PC와 휴대폰은 같은 주소·같은 파일을 씁니다. 화면 폭이 900px 이하이면 휴대폰 배치로 자동 전환됩니다(`css/common/layout.css`의 `@media`).
- 휴대폰에서 안 열리면: Windows 방화벽이 Python 접속을 막고 있을 수 있습니다. 처음 실행 때 뜨는 방화벽 창에서 "개인 네트워크" 허용을 누릅니다.

### 휴대폰 데이터로 접속: `외부공개주소켜기.bat`
1. `서버켜기.bat`을 먼저 실행합니다.
2. `외부공개주소켜기.bat`을 더블클릭합니다.
3. 창 로그에 나오는 `https://....trycloudflare.com` 주소를 휴대폰에서 엽니다.

- 필요한 프로그램: cloudflared (`winget install --id Cloudflare.cloudflared --source winget`)
- 주소는 실행할 때마다 바뀝니다.
- 주소를 아는 사람은 누구나 접속할 수 있습니다. 시연이 끝나면 창을 닫아 끕니다.

### 직접 명령으로 실행 (Windows PowerShell)

처음 한 번만:

```powershell
cd "프로젝트 폴더 경로"
py -3.14 -m venv ".venv-$env:COMPUTERNAME"
& ".\.venv-$env:COMPUTERNAME\Scripts\Activate.ps1"
pip install -r requirements.txt
```

- 가상환경은 PC마다 따로 만듭니다. 다른 PC에서 만든 가상환경은 그 PC의 Python 경로를 가리켜 `No Python at ...` 오류가 납니다.
- 폴더 이름에 컴퓨터 이름을 붙여(`.venv-컴퓨터이름`) 여러 PC가 같은 폴더를 써도 겹치지 않게 합니다. `서버켜기.bat`도 같은 이름을 씁니다.
- Python 3.14가 없는 PC에서는 `py -3.14` 대신 `python`을 씁니다. Django 5.2는 Python 3.10~3.14를 지원합니다.

`.env` 파일이 없으면 만들고 아래 세 줄을 넣습니다.

```
SECRET_KEY=아무_긴_문자열
DEBUG=True
ALLOWED_HOSTS=127.0.0.1,localhost,192.168.0.44,.trycloudflare.com
```

- `ALLOWED_HOSTS`에 없는 주소로 들어오면 `Bad Request (400)`이 나옵니다. 와이파이가 바뀌어 PC의 IP가 달라지면 이 줄의 IP를 고칩니다.

서버 켜기:

```powershell
& ".\.venv-$env:COMPUTERNAME\Scripts\Activate.ps1"
python manage.py runserver 0.0.0.0:8000
```

브라우저에서 http://127.0.0.1:8000/ 을 엽니다. `0.0.0.0`은 휴대폰 접속도 받는다는 뜻입니다. PC에서만 볼 거라면 `python manage.py runserver`만 써도 됩니다.

## 폴더 구조

```
웹 코딩_django/
├─ 서버켜기.bat            더블클릭 서버 실행 (PC·휴대폰 주소 표시)
├─ 외부공개주소켜기.bat    임시 인터넷 주소 만들기 (휴대폰 데이터 접속용)
├─ manage.py              서버 실행·관리 명령의 입구
├─ .env                   SECRET_KEY, DEBUG, ALLOWED_HOSTS (Git에 올리지 않음)
├─ requirements.txt       패키지 버전 고정
├─ 배포안내.md            외부 배포(PythonAnywhere) 방법
├─ stocknote/             프로젝트 설정
│  ├─ settings.py         앱 등록, .env 읽기, 언어·시간대
│  └─ urls.py             프로젝트 주소표 (admin + pages 앱 include)
├─ accounts/              로그인·로그아웃·회원가입 앱
│  ├─ forms.py            회원가입·로그인 입력 검사 (UserCreationForm, AuthenticationForm)
│  ├─ views.py            회원가입·로그인·로그아웃 함수
│  ├─ urls.py             계정 주소표
│  ├─ templates/accounts/ auth_base.html(공통 틀), login.html, signup.html
│  └─ static/accounts/    auth.css
└─ pages/                 모두의 리서치 화면 앱
   ├─ urls.py             앱 주소표 (app_name = "pages")
   ├─ views.py            화면마다 함수 하나 (render)
   ├─ templates/404.html  없는 주소 화면 (배포 모드에서만)
   ├─ templates/pages/    base.html(공통 틀) + 화면 11개
   └─ static/pages/
      ├─ css/common/      base.css(글꼴·색), components.css(부품), layout.css(화면 틀)
      ├─ css/pages/       화면별 CSS (템플릿과 같은 이름: strategy.css …)
      ├─ js/data.js       임시 데이터
      ├─ js/common/       core.js, layout.js, chart.js, ui.js, init.js
      └─ js/pages/        화면별 JS (템플릿과 같은 이름: strategy.js …)
```

## 공식 문서 근거

| 적용한 것 | 근거 문서 |
|---|---|
| 앱마다 `urls.py`를 두고 `include()`로 연결 | [Django 튜토리얼 1](https://docs.djangoproject.com/ko/5.2/intro/tutorial01/) |
| 템플릿을 `templates/pages/` 안에 둠 (이름공간) | [Django 튜토리얼 3](https://docs.djangoproject.com/ko/5.2/intro/tutorial03/) |
| `app_name`과 `{% url 'pages:learn' %}`로 주소 쓰기 | [Django 튜토리얼 3](https://docs.djangoproject.com/ko/5.2/intro/tutorial03/) |
| 정적 파일을 `static/pages/` 안에 둠 (이름공간) | [정적 파일 관리](https://docs.djangoproject.com/ko/5.2/howto/static-files/) |
| `base.html` + `{% extends %}`, `{% block %}` | [템플릿 언어: 템플릿 상속](https://docs.djangoproject.com/ko/5.2/ref/templates/language/) |
| `{% load static %}`, `{% static %}`으로 정적 파일 주소 쓰기 | [정적 파일 관리](https://docs.djangoproject.com/ko/5.2/howto/static-files/) |
| 회원가입·로그인을 Form 클래스로 검사 | [인증 기본 폼](https://docs.djangoproject.com/ko/5.2/topics/auth/default/#built-in-forms) |
| 배포용 `STATIC_ROOT`, `collectstatic` | [정적 파일 배포](https://docs.djangoproject.com/ko/5.2/howto/static-files/deployment/) |
| SECRET_KEY·DEBUG를 코드 밖(.env)에서 읽음 | [배포 점검표](https://docs.djangoproject.com/ko/5.2/howto/deployment/checklist/) |
| `ALLOWED_HOSTS`에 `*` 대신 주소 목록, `.trycloudflare.com` 하위 주소 허용 | [설정: ALLOWED_HOSTS](https://docs.djangoproject.com/ko/5.2/ref/settings/#allowed-hosts) |
| `config()`, `Csv()`로 .env 값 읽기 | [python-decouple](https://github.com/HBNetwork/python-decouple) |

## 화면 하나를 고칠 때 볼 파일

예: 투자 전략 화면

| 고칠 것 | 파일 |
|---|---|
| 글·구조(HTML) | `pages/templates/pages/strategy.html` |
| 모양(CSS) | `pages/static/pages/css/pages/strategy.css` |
| 동작(JS) | `pages/static/pages/js/pages/strategy.js` |
| 주소 | `pages/urls.py` |

모든 화면에 함께 적용할 것은 `css/common/`, `js/common/`, `templates/pages/base.html`을 고칩니다.

## 주소

| 주소 | 화면 |
|---|---|
| `/` | 처음 화면 |
| `/level/`, `/quiz/` | 모드 선택, 모드 추천 퀴즈 |
| `/home-beginner/`, `/home-expert/` | 입문자 홈, 숙련자 홈 |
| `/stock/?id=sp500` | 종목·ETF |
| `/learn/?step=3` | 학습 |
| `/glossary/?q=PER` | 용어 사전 |
| `/strategy/`, `/review/`, `/chat/` | 투자 전략, 보고서 평가, AI에게 질문 |
| `/accounts/login/`, `/accounts/signup/` | 로그인, 회원가입 |
| `/accounts/logout/` | 로그아웃 (POST 전용) |

## 회원 데이터

- 계정은 프로젝트 맨 위 `db.sqlite3`의 `auth_user` 표에, 로그인 상태는 `django_session` 표에 저장됩니다.
- 비밀번호는 원문이 아니라 해시로 저장됩니다.
- `db.sqlite3`는 Git에 올리지 않으므로 계정은 PC마다 따로 있습니다. 표는 `서버켜기.bat`이 실행될 때 만들어집니다.
- 저장된 계정을 보려면 `python manage.py createsuperuser`로 관리자를 만든 뒤 `/admin/`에 접속합니다.

## 외부 배포

- 방법은 `배포안내.md`에 있습니다. 배포 서버에서는 `.env`의 `DEBUG=False`로 둡니다.

## 아직 하지 않은 것

- 데이터는 아직 `static/pages/js/data.js`(임시 데이터)에 있습니다. 모델(DB)을 만들면 옮길 예정입니다.
- 보고서 평가와 AI 답변은 화면 동작만 있고 서버 처리는 없습니다.
