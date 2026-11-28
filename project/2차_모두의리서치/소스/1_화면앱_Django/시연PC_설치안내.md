# 시연 PC 화면 설치 안내

엔진이 있는 PC에 이 화면(Django)을 설치해, 같은 PC의 엔진(127.0.0.1:4395)에 붙이는 방법입니다.
엔진과 화면 모두 이 PC 안에서만 열고, 네트워크로는 열지 않습니다.

## 1. 미리 준비할 것

| 항목 | 내용 |
| --- | --- |
| Python | 3.10~3.14 중 하나. 엔진용 Python(3.12)이 이미 있으면 추가 설치 없음 |
| 인터넷 | 처음 설치 때만 필요. 패키지 8개(Django 5.2 등)를 내려받음 |
| 그 밖의 프로그램 | 없음. DB는 파일형(SQLite)이라 따로 설치하지 않음 |
| 로그인 계정 | 필요 없음. 근거 리서치 화면은 로그인 없이 열림 |

확인 명령(PowerShell):

```powershell
py --version
```

## 2. 받을 파일

- 화면 폴더 압축본 1개(약 100MB). 리허설 날 최신본을 가져갑니다.
- 아래는 압축본에 넣지 않습니다. PC마다 새로 만들거나 비밀값이라서입니다.
  - `.venv-*` 폴더(가상환경)
  - `.env`(비밀 키)
  - `db.sqlite3`(회원 DB)

## 3. 설치 (처음 한 번)

압축을 푼 폴더에서 PowerShell을 엽니다.

```powershell
py -m venv ".venv-$env:COMPUTERNAME"
& ".\.venv-$env:COMPUTERNAME\Scripts\python.exe" -m pip install -r requirements.txt
Copy-Item -LiteralPath ".env.example" -Destination ".env"
& ".\.venv-$env:COMPUTERNAME\Scripts\python.exe" -c "import secrets; print(secrets.token_urlsafe(50))"
```

- 마지막 줄에 나온 문자열을 `.env`의 `SECRET_KEY=` 뒤에 붙여 넣습니다.
- `.env`의 `MRN_ENGINE_URL=http://127.0.0.1:4395`는 그대로 둡니다.

```powershell
& ".\.venv-$env:COMPUTERNAME\Scripts\python.exe" manage.py migrate
```

## 4. 실행 (시연 때마다)

1. 엔진 폴더의 `start.cmd`를 먼저 실행합니다. `Ready: http://127.0.0.1:4395`가 나오면 됩니다.
2. 화면 폴더에서 아래 명령을 실행합니다.

```powershell
& ".\.venv-$env:COMPUTERNAME\Scripts\python.exe" manage.py runserver 127.0.0.1:8000
```

3. 브라우저에서 http://127.0.0.1:8000/research/ 를 엽니다. 처음 한 번은 **Ctrl+F5**로 새로고침합니다.

- `서버켜기.bat`은 쓰지 않습니다. 같은 와이파이의 다른 기기에도 화면을 여는 방식(0.0.0.0)이라 이번 원칙과 맞지 않습니다.

## 5. 리허설 확인 순서

1. 회사 선택(예: 005930) → 「환율·금리 영향」 실행 → 답 카드와 「근거 ›」 서랍이 열리는지
2. 「증권사 실적 전망」 실행 → 「보류」 없이 답이 나오는지(증권사 PDF가 있는 엔진이라서)
3. AI 길잡이(A8): 엔진 `local-env.cmd`에 아래 두 줄을 넣고 `stop.cmd` → `start.cmd`. 화면의 「AI 길잡이」 켜기 단추가 눌리는지

```
set MODU_NODES_LLM_URL=http://127.0.0.1:11434/v1
set MODU_NODES_LLM_MODEL=모델이름
```

## 6. 끄기

- 화면: 실행 중인 창에서 **Ctrl+C**
- 엔진: 엔진 폴더의 `stop.cmd`
