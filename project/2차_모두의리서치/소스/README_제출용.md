# 모두의리서치 · 기업분석 — 소스코드 제출본 (v0.39.49)

근거로 찾고, 반론으로 검증하는 투자 리서치 앱. **연구·학습용**이며 투자 권유가 아닙니다.

## 구성
```
모두의리서치_소스코드/
├─ 1_화면앱_Django/      사용자가 보는 웹 화면 (Django 5.2, Python 3.10+)
│   ├─ stocknote/        프로젝트 설정
│   ├─ accounts/         가입·로그인·AI 사용 한도
│   └─ pages/            화면(템플릿·CSS·JS), 엔진 연결(engine_proxy.py), 테스트
├─ 2_엔진_FastAPI/        리서치 계산 엔진 (FastAPI, Python 3.12)
│   ├─ mrn/              6축 × 노드(T·N) 계산, 근거 검증 관문, 확인서
│   ├─ web/              전문가 모드 화면(단계 그림판)
│   ├─ vendor/           공식 공시 원문 대조 스크립트와 원문 사본(공개 공시)
│   ├─ tests/            엔진 테스트
│   └─ docs/, scripts/   설계 문서·도구
└─ README_제출용.md
```

## 구조 한눈에
```
[브라우저] → [화면 앱 Django :8000] → /api/* 전달 → [엔진 FastAPI :4395] → 공시·시세·증권사 자료(연구용, 제출본 제외)
```
- 화면은 엔진의 /api/만 부르고 계산은 하지 않음. 엔진은 숫자마다 출처(공시 원문 표·셀)와 계산식을 남기고, 「근거 확인서」로 누구나 같은 자료로 다시 계산(검산)할 수 있음.
- 새 메뉴(하는 일 7가지): 무엇부터 하지? · 오늘의 시장·학습 진도 · 배우기 · 회사 찾아보기 · 증권사 추정 · 내 기록·알림 · 전문가 모드 (옛 메뉴는 주소 ?menu=old)

## 실행 (요약)
화면 앱
```
cd 1_화면앱_Django
python -m venv .venv && .venv\Scripts\activate      (리눅스: source .venv/bin/activate)
pip install -r requirements.txt
copy .env.example .env                               (SECRET_KEY 등 채우기)
python manage.py migrate
python manage.py runserver 8765
python manage.py test pages accounts                 (테스트)
```
엔진
```
cd 2_엔진_FastAPI
setup.cmd → local-env.example.cmd 를 local-env.cmd 로 복사해 키 입력 → start.cmd   (Windows)
test.cmd                                             (테스트)
```

## 제출본에서 뺀 것 (의도적으로)
- 키·비밀번호: local-env.cmd, .env (빈 틀 .env.example·local-env.example.cmd만 포함)
- 자료: 엔진 data/(DB·스냅샷), 증권사 보고서 PDF(재배포 금지), 시세(KIS) 자료, 회원 DB(db.sqlite3)
- 팀원 개인 작업 폴더·문서, 운용실(자동매매 연구) 결과, 백업·가상환경·캐시
→ 따라서 그대로 실행하면 화면은 열리지만 엔진 자료가 없어 일부 답은 「자료 없음/보류」로 나옵니다.

## 만든 사람
PM 김성욱 (모두의리서치 팀) · 개발 도구로 AI(Claude)를 활용한 바이브코딩 방식
